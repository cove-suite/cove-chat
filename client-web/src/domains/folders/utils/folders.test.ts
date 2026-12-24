import { describe, expect, it } from 'vitest';

import type { Channel } from '@/types/api';
import { selectVisibleChannels } from '@/domains/channels/utils/channel-list';
import type { Folder } from '../store/folders.store';
import { editFolder, insertFolder, MAX_FOLDERS, moveFolder, newFolderId, removeFolder, stepTarget, unreadChats } from './folders';

const folder = (id: string, ids: string[] = []): Folder => ({ id, name: id, icon: 'folder', channel_ids: ids });
const chat = (id: string, extra: Partial<Channel> = {}) => ({ id, name: id, kind: 'group', members: [], ...extra }) as unknown as Channel;
const order = (folders: Folder[]) => folders.map((f) => f.id).join('');

describe('folder edits', () => {
	const list = [folder('a', ['1']), folder('b'), folder('c')];

	it('gives the same result when applied twice (a retry after a conflict)', () => {
		for (const change of [insertFolder(folder('d')), removeFolder('b'), editFolder('a', { name: 'x' }, ['2'], ['1']), moveFolder('a', null)]) {
			expect(change(change(list))).toEqual(change(list));
		}
	});

	it('merges one edit into a list changed elsewhere', () => {
		const elsewhere = [folder('b'), folder('a', ['1', '9'])];
		expect(editFolder('a', {}, ['2'], ['1'])(elsewhere)[1].channel_ids).toEqual(['9', '2']);
		expect(editFolder('gone', {}, ['2'])(elsewhere)).toEqual(elsewhere);
	});

	it('reorders by steps and drops', () => {
		expect(order(moveFolder('b', stepTarget(list, 1, -1))(list))).toBe('bac');
		expect(order(moveFolder('b', stepTarget(list, 1, 1))(list))).toBe('acb');
		expect(order(moveFolder('c', 'a')(list))).toBe('cab');
		expect(order(moveFolder('a', 'gone')(list))).toBe('abc');
	});

	it('restores a deleted folder to its place and keeps the limit', () => {
		expect(order(insertFolder(list[1], 1)(removeFolder('b')(list)))).toBe('abc');
		const full = Array.from({ length: MAX_FOLDERS }, (_, i) => folder(String(i)));
		expect(insertFolder(folder('x'))(full)).toBe(full);
	});

	it('makes v4 style ids', () => {
		expect(newFolderId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
	});
});

const channels = [
	chat('dm', { name: '', members: ['me', 'sara'], unread_count: 3 }),
	chat('group', { unread_count: 1 }),
	chat('muted', { unread_count: 5, muted_until: '9999-12-31T23:59:59Z' }),
	chat('archived', { unread_count: 2, archived: true }),
	chat('marked', { marked_unread: true }),
	chat('read'),
];

describe('badges', () => {
	it('counts unread chats that are not muted', () => {
		expect(unreadChats(channels, 'all')).toBe(2);
		expect(unreadChats(channels, 'dms')).toBe(1);
		expect(unreadChats(channels, 'channels')).toBe(1);
		expect(unreadChats(channels, folder('f', ['muted', 'archived', 'read', 'unknown']))).toBe(1);
	});
});

describe('list filtering', () => {
	const list = (args: { only?: string[]; unreadOnly?: boolean; keepId?: string }) =>
		selectVisibleChannels({ channels, tab: 'all', query: '', displayName: (c) => c.name, ...args }).map((c) => c.id).sort();

	it('lists a folder with its archived chats and ignores unknown ids', () => {
		expect(list({ only: ['archived', 'read', 'unknown'] })).toEqual(['archived', 'read']);
	});

	it('keeps unread and marked chats, and the open one until another is opened', () => {
		expect(list({ unreadOnly: true })).toEqual(['dm', 'group', 'marked', 'muted']);
		expect(list({ unreadOnly: true, keepId: 'read' })).toContain('read');
		expect(list({ unreadOnly: true, only: ['read', 'dm'] })).toEqual(['dm']);
	});
});
