import { beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';

import type { Channel } from '@/types/api';

const ws = vi.hoisted(() => ({
	wsSendMessage: vi.fn<(...args: unknown[]) => Promise<boolean>>(async () => true),
	handlers: new Map<string, (payload: unknown) => void>(),
	key: new Uint8Array(32) as Uint8Array | undefined,
}));
vi.mock('@/ws', () => ({
	wsSendMessage: ws.wsSendMessage,
	getChannelKey: () => ws.key,
	decryptMessage: vi.fn(),
	onWS: (type: string, handler: (payload: unknown) => void) => {
		ws.handlers.set(type, handler);
		return () => {};
	},
}));
const upload = vi.hoisted(() => vi.fn());
vi.mock('@/domains/files/utils/upload-encrypted-file', () => ({ encryptAndUploadFile: upload }));
vi.mock('@/domains/messages/hooks/use-attachments', () => ({ describeMedia: async () => ({}) }));
vi.mock('@/domains/uploads/utils/media-info', () => ({ readMediaInfo: async () => ({ width: 4, height: 3 }) }));
vi.mock('@/utils/notifications', () => ({ playNotificationSound: vi.fn() }));
vi.mock('@/store/store', () => ({
	useAppStore: { getState: () => ({ wsState: 'connected' }) },
	useAuthStore: { getState: () => ({ user: { id: 'me' } }) },
}));

import { localFile, resetOutbox, retryItem, sendPicked, settle } from './send';
import { useOutbox, type Picked } from './store/outbox.store';

const channel = { id: 'c1' } as Channel;
// Item ids are unique in the app; uploads are remembered by them.
let made = 0;
const picked = (names: string[]): Picked[] => names.map((name) => ({ id: `${++made}`, file: new File(['x'], name, { type: 'image/png' }), asDocument: false }));
const uploaded = (name: string) => ({ fileId: `f-${name}`, processed: {}, metadata: (extra: object) => JSON.stringify({ file_id: `f-${name}`, ...extra }) });
/** The body and the group fields of each send. */
const sent = () => ws.wsSendMessage.mock.calls.map((c) => ({ body: JSON.parse(c[1] as string), group: c[8] as { group_id: string; group_pos: number; group_size: number } | undefined }));
const items = () => useOutbox.getState().batches.flatMap((b) => b.items);

beforeEach(() => {
	useOutbox.setState({ batches: [], picked: {}, progress: {} });
	ws.wsSendMessage.mockClear();
	ws.key = new Uint8Array(32);
	upload.mockReset();
	upload.mockImplementation(async ({ file }: { file: File }) => uploaded(file.name));
	URL.createObjectURL = vi.fn(() => 'blob:x');
	URL.revokeObjectURL = vi.fn();
});

describe('sending several files', () => {
	it('waits for every upload, then sends in order with one caption', async () => {
		let finishFirst = () => {};
		upload.mockImplementation(async ({ file }: { file: File }) => {
			if (file.name === 'a.png') await new Promise<void>((resolve) => (finishFirst = resolve));
			return uploaded(file.name);
		});
		sendPicked({ channel, picked: picked(['a.png', 'b.png', 'c.png']), asOne: true, caption: ' Trip ' });
		expect(items().map((i) => i.status)).toEqual(['uploading', 'uploading', 'uploading']);
		await waitFor(() => expect(upload).toHaveBeenCalledTimes(3));
		expect(ws.wsSendMessage).not.toHaveBeenCalled();
		finishFirst();
		await waitFor(() => expect(ws.wsSendMessage).toHaveBeenCalledTimes(3));
		expect(sent().map((s) => [s.body.file_id, s.group?.group_pos, s.group?.group_size, s.body.caption])).toEqual([
			['f-a.png', 0, 3, 'Trip'],
			['f-b.png', 1, 3, undefined],
			['f-c.png', 2, 3, undefined],
		]);
		expect(new Set(sent().map((s) => s.group?.group_id)).size).toBe(1);
		expect(sent()[0].body.width).toBe(4);
	});

	it('sends the others when one fails, and that one in its place on retry', async () => {
		upload.mockImplementation(async ({ file }: { file: File }) => {
			if (file.name === 'a.png') throw new Error('no');
			return uploaded(file.name);
		});
		sendPicked({ channel, picked: picked(['a.png', 'b.png', 'c.png']), asOne: true, caption: 'Trip' });
		await waitFor(() => expect(ws.wsSendMessage).toHaveBeenCalledTimes(2));
		expect(sent().map((s) => [s.group?.group_pos, s.group?.group_size, s.body.caption])).toEqual([
			[1, 2, 'Trip'],
			[2, 2, undefined],
		]);
		const first = items().find((i) => i.file.name === 'a.png')!;
		expect(first.status).toBe('failed');

		upload.mockImplementation(async ({ file }: { file: File }) => uploaded(file.name));
		await retryItem(useOutbox.getState().batches[0].id, first.id);
		expect(sent()[2].group?.group_pos).toBe(0);
		expect(sent()[2].group?.group_id).toBe(sent()[0].group?.group_id);
		expect(sent()[2].body.caption).toBe('Trip');
	});

	it('without groups sends each file as an ordinary message', async () => {
		sendPicked({ channel, picked: picked(['a.png', 'b.png']), asOne: false, caption: '' });
		await waitFor(() => expect(ws.wsSendMessage).toHaveBeenCalledTimes(2));
		expect(sent().every((s) => s.group === undefined)).toBe(true);
	});

	it('follows what the server says about a part', async () => {
		sendPicked({ channel, picked: picked(['a.png', 'b.png']), asOne: true, caption: '' });
		await waitFor(() => expect(ws.wsSendMessage).toHaveBeenCalledTimes(2));
		const group_id = sent()[0].group!.group_id;
		const refuse = (code: string, group_pos: number) => ws.handlers.get('message_error')!({ channel_id: 'c1', code, group_id, group_pos });

		refuse('group_position_taken', 0);
		expect(items().map((i) => i.file.name)).toEqual(['b.png']);
		refuse('group_closed', 1);
		await waitFor(() => expect(ws.wsSendMessage).toHaveBeenCalledTimes(3));
		expect(sent()[2].group).toBeUndefined();
	});

	it('gives up a place once the real message is listed', async () => {
		sendPicked({ channel, picked: picked(['a.png']), asOne: true, caption: '' });
		await waitFor(() => expect(ws.wsSendMessage).toHaveBeenCalledTimes(1));
		settle('f-a.png');
		await waitFor(() => expect(items()).toEqual([]), { timeout: 3000 });
	});
});

describe('what may not stay or leave', () => {
	it('gives up everything on reset, and an upload ending later does nothing', async () => {
		let finish = () => {};
		let keep: () => boolean = () => true;
		upload.mockImplementation(async (o: { file: File; keep: () => boolean }) => {
			keep = o.keep;
			if (o.file.name === 'late.png') await new Promise<void>((resolve) => (finish = resolve));
			return uploaded(o.file.name);
		});
		sendPicked({ channel, picked: picked(['done.png', 'late.png']), asOne: true, caption: 'Mine' });
		await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
		await waitFor(() => expect(localFile('f-done.png')).toBeDefined());
		useOutbox.getState().pick('c1', [new File(['x'], 'picked.png')], false);

		resetOutbox();
		expect(useOutbox.getState()).toMatchObject({ batches: [], picked: {}, progress: {} });
		expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
		expect(localFile('f-done.png')).toBeUndefined();
		expect(keep()).toBe(false);
		finish();
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(localFile('f-late.png')).toBeUndefined();
		expect(ws.wsSendMessage).not.toHaveBeenCalled();
	});

	it('sends nothing without the key of the chat', async () => {
		upload.mockImplementation(async ({ file }: { file: File }) => {
			ws.key = undefined;
			return uploaded(file.name);
		});
		sendPicked({ channel, picked: picked(['a.png']), asOne: true, caption: '' });
		await waitFor(() => expect(items()[0]?.status).toBe('failed'));
		expect(ws.wsSendMessage).not.toHaveBeenCalled();
	});

	it('keeps the caption when every upload failed and a later file is retried first', async () => {
		upload.mockRejectedValue(new Error('no'));
		sendPicked({ channel, picked: picked(['a.png', 'b.png', 'c.png']), asOne: true, caption: 'Trip' });
		await waitFor(() => expect(items().map((i) => i.status)).toEqual(['failed', 'failed', 'failed']));
		upload.mockImplementation(async ({ file }: { file: File }) => uploaded(file.name));
		const [a, b, c] = items();
		const batch = useOutbox.getState().batches[0].id;
		await retryItem(batch, b.id);
		await retryItem(batch, c.id);
		await retryItem(batch, a.id);
		expect(sent().map((s) => [s.group?.group_pos, s.body.caption])).toEqual([
			[1, 'Trip'],
			[2, undefined],
			[0, 'Trip'],
		]);
	});

	it('cleans up a part the server says it already has', async () => {
		sendPicked({ channel, picked: picked(['a.png', 'b.png']), asOne: true, caption: '' });
		await waitFor(() => expect(ws.wsSendMessage).toHaveBeenCalledTimes(2));
		ws.handlers.get('message_error')!({ channel_id: 'c1', code: 'group_position_taken', group_id: sent()[0].group!.group_id, group_pos: 0 });
		expect(items().map((i) => i.file.name)).toEqual(['b.png']);
		expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x');
		expect(Object.keys(useOutbox.getState().progress)).toEqual([items()[0].id]);
	});
});
