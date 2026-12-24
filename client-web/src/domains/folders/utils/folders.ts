import { isMuted } from '@/domains/channels/utils/chat-prefs';
import { isDirectMessage } from '@/utils/channel';
import type { Channel } from '@/types/api';
import type { Folder, FolderChange } from '../store/folders.store';

export const MAX_FOLDERS = 20;
export const MAX_FOLDER_CHATS = 200;
export const MAX_FOLDER_NAME = 24;

export const newFolderId = () =>
	'10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
		(Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16),
	);

/** Adds `folder` at `index` (the end by default) unless it is there already or the list is full. */
export const insertFolder = (folder: Folder, index?: number): FolderChange => (folders) => {
	if (folders.length >= MAX_FOLDERS || folders.some((f) => f.id === folder.id)) return folders;
	const next = [...folders];
	next.splice(index ?? next.length, 0, folder);
	return next;
};

export const removeFolder = (id: string): FolderChange => (folders) => folders.filter((f) => f.id !== id);

const mapFolder = (id: string, fn: (f: Folder) => Folder): FolderChange => (folders) =>
	folders.map((f) => (f.id === id ? fn(f) : f));

const withChats = (ids: string[], added: string[], removed: string[]) => {
	const kept = ids.filter((c) => !removed.includes(c));
	return [...kept, ...added.filter((c) => !kept.includes(c))].slice(0, MAX_FOLDER_CHATS);
};

/** An edit of one folder: chats are added and removed one by one, so another device's changes to them stay. */
export const editFolder = (
	id: string,
	patch: Partial<Pick<Folder, 'name' | 'icon'>>,
	added: string[] = [],
	removed: string[] = [],
): FolderChange => mapFolder(id, (f) => ({ ...f, ...patch, channel_ids: withChats(f.channel_ids, added, removed) }));

/** Puts folder `id` in front of `beforeId`, or at the end when that is null. */
export const moveFolder = (id: string, beforeId: string | null): FolderChange => (folders) => {
	const moved = folders.find((f) => f.id === id);
	if (!moved || id === beforeId) return folders;
	const rest = folders.filter((f) => f !== moved);
	const at = beforeId === null ? rest.length : rest.findIndex((f) => f.id === beforeId);
	if (at < 0) return folders;
	rest.splice(at, 0, moved);
	return rest;
};

/** The `beforeId` that moves the folder at `index` one step back (-1) or forward (1). */
export const stepTarget = (folders: Folder[], index: number, step: -1 | 1) =>
	folders[step < 0 ? index - 1 : index + 2]?.id ?? null;

/**
 * The badge of a tab or folder: chats with unread messages that are not muted. A folder counts the chats in it,
 * archived ones too; the three built-in tabs leave archived chats out, as their lists do.
 */
export function unreadChats(channels: Channel[], of: 'all' | 'dms' | 'channels' | Folder, now = Date.now()): number {
	const ids = typeof of === 'string' ? null : new Set(of.channel_ids);
	return channels.filter(
		(c) =>
			(c.unread_count ?? 0) > 0 &&
			!isMuted(c, now) &&
			(ids ? ids.has(c.id) : !c.archived && (of === 'all' || (of === 'dms') === isDirectMessage(c))),
	).length;
}
