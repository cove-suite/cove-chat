import { toast } from 'sonner';

import { apiClient, apiUpdateChannelPrefs, APIError, request } from '@/api/client';
import i18n from '@/i18n';
import { useChannelStore } from '@/store/store';
import { wsSendReadReceipt } from '@/ws';
import { laterIso } from '@/domains/messages/utils/unread-divider';
import type { Channel } from '@/types/api';
import {
	useFoldersStore,
	type FolderChange,
	type FolderState,
} from '../store/folders.store';

const URL = '/api/me/folders';

const shown = (confirmed: FolderState | null, pending: FolderChange[]) =>
	pending.reduce((folders, change) => change(folders), confirmed?.folders ?? []);

/** Takes the server's state (an answer, or `folders_update` from another session); an older version is ignored. */
export function applyServerFolders(state: unknown) {
	const next = state as FolderState | null;
	if (typeof next?.version !== 'number') return;
	useFoldersStore.setState((s) => {
		if (s.confirmed && next.version < s.confirmed.version) return s;
		const confirmed = { version: next.version, folders: next.folders ?? [] };
		return { confirmed, folders: shown(confirmed, s.pending) };
	});
}

/** Forgets the folders of a previous account. */
export function ownFolders(owner: string) {
	if (useFoldersStore.getState().owner === owner) return;
	useFoldersStore.setState({ owner, folders: [], confirmed: null, pending: [], unreadOnly: false, editor: null });
}

export async function loadFolders() {
	try {
		applyServerFolders(await request<FolderState>(apiClient.get(URL)));
	} catch {
		/* offline: the next connect retries */
	}
}

const addPending = (change: FolderChange) =>
	useFoldersStore.setState((s) => ({ pending: [...s.pending, change], folders: change(s.folders) }));

const dropPending = (change: FolderChange) =>
	useFoldersStore.setState((s) => {
		const pending = s.pending.filter((c) => c !== change);
		return { pending, folders: shown(s.confirmed, pending) };
	});

let queue: Promise<unknown> = Promise.resolve();

/**
 * Shows `change` at once and saves it, one save at a time. When the list changed elsewhere (409) the change is applied
 * to the new list and sent once more; a failure takes it back.
 */
export function commitFolders(change: FolderChange): Promise<boolean> {
	addPending(change);
	const run = queue.then(async () => {
		try {
			if (!useFoldersStore.getState().confirmed) await loadFolders();
			for (let retried = false; ; retried = true) {
				const { confirmed } = useFoldersStore.getState();
				if (!confirmed) throw new Error('folders not loaded');
				try {
					const body = { version: confirmed.version, folders: change(confirmed.folders) };
					applyServerFolders(await request<FolderState>(apiClient.put(URL, body)));
					return true;
				} catch (err) {
					if (retried || !(err instanceof APIError) || err.status !== 409) throw err;
					applyServerFolders(err.data);
					if (useFoldersStore.getState().confirmed?.version === confirmed.version) await loadFolders();
				}
			}
		} catch {
			toast.error(i18n.t('folders.save_failed'));
			return false;
		} finally {
			dropPending(change);
		}
	});
	queue = run;
	return run;
}

const patchChannel = (id: string, patch: (c: Channel) => Partial<Channel>) =>
	useChannelStore.setState((s) => ({ channels: s.channels.map((c) => (c.id === id ? { ...c, ...patch(c) } : c)) }));

export async function markUnread(id: string) {
	patchChannel(id, () => ({ marked_unread: true }));
	try {
		useChannelStore.getState().setChannelPrefs(await apiUpdateChannelPrefs(id, { marked_unread: true }));
	} catch {
		patchChannel(id, () => ({ marked_unread: false }));
		toast.error(i18n.t('sidebar.prefs_failed'));
	}
}

/** The normal read receipt, which also clears the mark on the server. */
export function markRead(id: string) {
	if (!wsSendReadReceipt(id)) {
		toast.error(i18n.t('sidebar.prefs_failed'));
		return;
	}
	patchChannel(id, (c) => ({
		unread_count: 0,
		marked_unread: false,
		last_read_at: laterIso(c.last_read_at, c.last_message_at) ?? c.last_read_at,
	}));
}
