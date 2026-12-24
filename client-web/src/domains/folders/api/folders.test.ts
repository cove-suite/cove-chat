import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), patch: vi.fn(), receipt: vi.fn(), error: vi.fn() }));

vi.mock('@/api/client', () => {
	class APIError extends Error {
		status: number;
		data: unknown;
		constructor(status: number, message: string, data?: unknown) {
			super(message);
			this.status = status;
			this.data = data;
		}
	}
	return { APIError, apiClient: { get: h.get, put: h.put }, apiUpdateChannelPrefs: h.patch, request: (p: Promise<unknown>) => p };
});
vi.mock('@/ws', () => ({ wsSendReadReceipt: h.receipt }));
vi.mock('sonner', () => ({ toast: { error: h.error } }));
vi.mock('@/store/store', async () => {
	const { create } = await import('zustand');
	const useChannelStore = create<{ channels: Record<string, unknown>[]; setChannelPrefs: (p: unknown) => void }>(() => ({
		channels: [],
		setChannelPrefs: () => {},
	}));
	return { useChannelStore };
});

import { APIError } from '@/api/client';
import { useChannelStore } from '@/store/store';
import { useFoldersStore } from '../store/folders.store';
import { editFolder, insertFolder } from '../utils/folders';
import { applyServerFolders, commitFolders, markRead, markUnread, ownFolders } from './folders';

const folder = (id: string, ids: string[] = []) => ({ id, name: id, icon: 'folder', channel_ids: ids });
const shown = () => useFoldersStore.getState().folders;
const chats = () => useChannelStore.getState().channels;

beforeEach(() => {
	vi.clearAllMocks();
	ownFolders(`user-${Math.random()}`);
	applyServerFolders({ version: 1, folders: [folder('a')] });
});

describe('saving folders', () => {
	it('shows the change at once and takes the answer', async () => {
		h.put.mockImplementation(async (_url, body) => ({ ...body, version: 2 }));
		const done = commitFolders(insertFolder(folder('b')));
		expect(shown()).toHaveLength(2);
		expect(await done).toBe(true);
		expect(useFoldersStore.getState().confirmed?.version).toBe(2);
	});

	it('merges into the new state after a 409 and retries once', async () => {
		h.put
			.mockRejectedValueOnce(new APIError(409, 'stale', { version: 5, folders: [folder('a', ['x']), folder('z')] }))
			.mockImplementation(async (_url, body) => ({ ...body, version: 6 }));
		expect(await commitFolders(editFolder('a', {}, ['y']))).toBe(true);
		expect(h.put).toHaveBeenLastCalledWith('/api/me/folders', { version: 5, folders: [folder('a', ['x', 'y']), folder('z')] });
	});

	it('rolls back on failure, and after a second conflict', async () => {
		h.put.mockRejectedValue(new Error('offline'));
		expect(await commitFolders(insertFolder(folder('b')))).toBe(false);
		expect(shown()).toEqual([folder('a')]);
		h.put.mockReset().mockRejectedValue(new APIError(409, 'stale', { version: 7, folders: [] }));
		h.get.mockResolvedValue({ version: 7, folders: [] });
		expect(await commitFolders(insertFolder(folder('b')))).toBe(false);
		expect(h.put).toHaveBeenCalledTimes(2);
		expect(shown()).toEqual([]);
		expect(h.error).toHaveBeenCalledTimes(2);
	});

	it('takes updates from other sessions and ignores older ones', () => {
		applyServerFolders({ version: 3, folders: [folder('n')] });
		applyServerFolders({ version: 2, folders: [] });
		expect(shown()).toEqual([folder('n')]);
	});
});

describe('another account', () => {
	it('starts empty', () => {
		ownFolders('someone-else');
		expect(shown()).toEqual([]);
	});
});

describe('mark as unread', () => {
	const put = (extra: object) => useChannelStore.setState({ channels: [{ id: 'c', ...extra } as never] });
	beforeEach(() => put({ unread_count: 0, last_read_at: '2026-01-01T00:00:00Z' }));

	it('marks without moving the read marker, and rolls back when refused', async () => {
		h.patch.mockResolvedValueOnce({});
		await markUnread('c');
		expect(chats()[0]).toMatchObject({ marked_unread: true, unread_count: 0, last_read_at: '2026-01-01T00:00:00Z' });
		expect(h.patch).toHaveBeenCalledWith('c', { marked_unread: true });
		h.patch.mockRejectedValueOnce(new Error('no'));
		await markUnread('c');
		expect(chats()[0].marked_unread).toBe(false);
	});

	it('mark as read sends the receipt and clears the mark; unsent, it changes nothing', () => {
		put({ unread_count: 4, marked_unread: true });
		h.receipt.mockReturnValueOnce(false);
		markRead('c');
		expect(chats()[0].unread_count).toBe(4);
		h.receipt.mockReturnValueOnce(true);
		markRead('c');
		expect(chats()[0]).toMatchObject({ unread_count: 0, marked_unread: false });
	});
});
