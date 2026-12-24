import { beforeAll, describe, expect, it, vi } from 'vitest';

import '../strings/register';
import { buildFeedItems, rowHas } from '@/domains/messages/utils/feed-items';
import type { Message } from '@/types/api';

import { loadAlbums } from '../lazy';
import type { OutBatch } from '../store/outbox.store';
import { collapse } from './collapse';
import { countLabel, partsLabel } from './label';
import { planSend } from './plan';
import { regroup } from './regroup';

vi.mock('@/ws', () => ({ wsSendMessage: vi.fn(), wsDeleteMessage: vi.fn(), getChannelKey: vi.fn(), decryptMessage: vi.fn(), onWS: vi.fn(() => () => {}), base64ToBytes: vi.fn() }));

const file = (id: string, extra: Partial<Message> & { mime?: string; caption?: string } = {}) => {
	const { mime = 'image/png', caption, ...rest } = extra;
	return {
		id,
		channel_id: 'c1',
		sender_id: 'u2',
		type: 'file',
		ciphertext: '',
		nonce: '',
		sent_at: '2026-01-01T10:00:00Z',
		text: JSON.stringify({ file_id: `f-${id}`, name: `${id}.png`, mime, size: 1, nonce: 'n', caption }),
		...rest,
	} as Message & { text?: string };
};
const part = (id: string, pos: number, extra: Parameters<typeof file>[1] = {}) => file(id, { group_id: 'group-12345', group_pos: pos, group_size: 3, ...extra });
const labels = { today: 'Today', yesterday: 'Yesterday' };

describe('files sent as one message', () => {
	beforeAll(() => loadAlbums());

	it('are one row with a stable key while parts arrive and go', () => {
		const older = file('a', { sent_at: '2026-01-01T09:00:00Z' });
		const newer = file('z', { sent_at: '2026-01-01T11:00:00Z' });
		const one = part('p1', 1);
		const zero = part('p0', 0, { sent_at: '2026-01-01T10:00:01Z' });
		const rows = (list: (Message & { text?: string })[]) => buildFeedItems(list, false, labels).filter((i) => i.type === 'msg');

		const first = rows([newer, one, older]);
		const second = rows([newer, zero, one, older]);
		expect(second.map((i) => i.id)).toEqual(first.map((i) => i.id));
		expect(second).toHaveLength(3);
		const group = second[1] as Extract<(typeof second)[number], { type: 'msg' }>;
		// The anchor is the lowest position, standing where the first file of the group did.
		expect(group.msg.id).toBe('p0');
		expect(group.msg.sent_at).toBe(one.sent_at);
		expect(group.parts?.map((p) => p.id)).toEqual(['p0', 'p1']);
		expect(rowHas(group, 'p1')).toBe(true);
	});

	it('keeps the same objects when nothing of the group changed', () => {
		const list = [part('p1', 1), part('p0', 0, { sent_at: '2026-01-01T10:00:01Z' })];
		const [a] = collapse(list);
		const [b] = collapse([file('new'), ...list]).slice(1);
		expect(b.msg).toBe(a.msg);
		expect(b.parts).toBe(a.parts);
	});

	it('looks like an ordinary message when one is left, and groups by sender', () => {
		const rows = collapse([part('mine', 1, { sender_id: 'u1' }), part('theirs', 0)]);
		expect(rows).toHaveLength(2);
		expect(rows[0].parts).toBeUndefined();
	});

	it('adds files on their way to their row, hiding those that arrived', () => {
		const batch: OutBatch = {
			id: 'b1',
			channelId: 'c1',
			groupId: 'group-12345',
			createdAt: '2026-01-01T12:00:00Z',
			items: [0, 1].map((pos) => ({ id: `i${pos}`, file: new File(['x'], 'x.png'), asDocument: false, pos, status: 'uploading' as const, fileId: pos ? undefined : 'f-p0' })),
		};
		const before = collapse([], [batch], 'me');
		expect(before).toHaveLength(1);
		const after = collapse([part('p0', 0, { sender_id: 'me' })], [batch], 'me');
		expect(after).toHaveLength(1);
		expect(after[0].id).toBe(before[0].id);
		expect(after[0].batchId).toBe('b1');
	});

	it('are named by what they are, with the caption', () => {
		expect(countLabel(['photo'], 4)).toBe('4 photos');
		expect(countLabel(['video'], 3)).toBe('3 videos');
		expect(countLabel(['photo', 'video'], 5)).toBe('5 photos and videos');
		expect(countLabel(['file'], 3)).toBe('3 files');
		expect(countLabel(['photo'], 1)).toBe('1 photo');
		expect(partsLabel([part('p0', 0, { caption: 'Trip' })])).toBe('3 photos, Trip');
	});

	it('go out as pictures first, ten to a message at most', () => {
		const picked = (name: string, type: string, asDocument = false) => ({ id: name, file: new File(['x'], name, { type }), asDocument });
		const list = [picked('a.pdf', 'application/pdf'), ...Array.from({ length: 11 }, (_, i) => picked(`${i}.png`, 'image/png'))];
		expect(planSend(list, true).map((p) => [p.group, p.items.length])).toEqual([
			[true, 10],
			[false, 1],
			[false, 1],
		]);
		// Without the switch (and so on a server without the capability) every file goes alone.
		expect(planSend(list, false).every((p) => !p.group && p.items.length === 1)).toBe(true);
	});

	it('are forwarded together under a new id in each chat', () => {
		const list = [part('p0', 0), part('p1', 1)];
		const of = regroup(list);
		const a = of(list[0])!('x');
		expect(of(list[1])!('x')).toEqual({ group_id: a.group_id, group_pos: 1, group_size: 2 });
		expect(of(list[0])!('y').group_id).not.toBe(a.group_id);
		expect(of(file('solo'))).toBeUndefined();
	});
});
