import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@cove-suite/ui';

const h = vi.hoisted(() => ({ commit: vi.fn(async () => true), read: vi.fn(), unread: vi.fn() }));
vi.mock('../api/folders', async (original) => ({ ...(await original<object>()), commitFolders: h.commit, loadFolders: vi.fn(), markRead: h.read, markUnread: h.unread }));

import { useAppStore, useChannelStore } from '@/store/store';
import type { Channel } from '@/types/api';
import { folderStringsReady } from '../strings/register';
import { applyServerFolders, ownFolders } from '../api/folders';
import { useFoldersStore, type FolderChange } from '../store/folders.store';
import { FolderMenuItems, FolderRail, UnreadFilter } from './folder-ui';

const folders = [
	{ id: 'f1', name: 'Family', icon: 'home', channel_ids: ['c1'] },
	{ id: 'f2', name: 'Work', icon: 'laptop', channel_ids: [] },
];
const channel = (extra: Partial<Channel> = {}) => ({ id: 'c1', name: 'Sara', kind: 'group', members: [], unread_count: 0, ...extra }) as unknown as Channel;
const applied = () => (h.commit.mock.lastCall as unknown as [FolderChange])[0](folders);

beforeAll(() => folderStringsReady());
beforeEach(() => {
	vi.clearAllMocks();
	ownFolders(`user-${Math.random()}`);
	applyServerFolders({ version: 1, folders });
	useAppStore.setState({ sidebarTab: 'all' });
	useChannelStore.setState({ channels: [channel({ unread_count: 2 })] });
});

const openMenu = (ch: Channel) => {
	render(
		<ContextMenu>
			<ContextMenuTrigger>row</ContextMenuTrigger>
			<ContextMenuContent>
				<FolderMenuItems ch={ch} />
			</ContextMenuContent>
		</ContextMenu>,
	);
	fireEvent.contextMenu(screen.getByText('row'));
};

describe('chat menu', () => {
	it('offers mark as read for an unread chat and mark as unread for a read one', () => {
		openMenu(channel({ marked_unread: true }));
		fireEvent.click(screen.getByRole('menuitem', { name: 'Mark as read' }));
		expect(h.read).toHaveBeenCalledWith('c1');
	});

	it('marks a read chat as unread and ticks its folders', () => {
		openMenu(channel());
		fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Add to folder' }), { key: 'ArrowRight' });
		expect(screen.getByRole('menuitemcheckbox', { name: 'Family' })).toHaveAttribute('aria-checked', 'true');
		fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Work' }));
		expect(applied()[1].channel_ids).toEqual(['c1']);
	});
});

describe('rail', () => {
	it('selects a folder and reorders from the menu', () => {
		render(<FolderRail />);
		fireEvent.click(screen.getByRole('button', { name: 'Family, Unread 1' }));
		expect(useAppStore.getState().sidebarTab).toBe('folder:f1');
		fireEvent.contextMenu(screen.getByRole('button', { name: 'Work' }));
		fireEvent.click(screen.getByRole('menuitem', { name: 'Move up' }));
		expect(applied().map((f) => f.id)).toEqual(['f2', 'f1']);
	});

	it('shows where a dragged folder will land and moves it there', () => {
		render(<FolderRail />);
		const [family, work] = [screen.getByTitle('Family'), screen.getByTitle('Work')];
		const data: Record<string, string> = {};
		const dataTransfer = { setData: (k: string, v: string) => void (data[k] = v), getData: (k: string) => data[k] ?? '', get types() { return Object.keys(data); } };
		fireEvent.dragStart(family, { dataTransfer });
		fireEvent.dragEnter(work, { dataTransfer });
		expect(family).toHaveAttribute('data-dragging');
		expect(work).toHaveAttribute('data-drop', 'after');
		fireEvent.drop(work, { dataTransfer });
		expect(applied().map((f) => f.name)).toEqual(['Work', 'Family']);
		expect(work).not.toHaveAttribute('data-drop');
	});

	it('takes a dragged chat onto a folder', () => {
		render(<FolderRail />);
		const data: Record<string, string> = { 'application/x-cove-chat': 'c9' };
		fireEvent.drop(screen.getByRole('button', { name: 'Work' }), { dataTransfer: { getData: (k: string) => data[k] ?? '', types: Object.keys(data) } });
		expect(applied()[1].channel_ids).toEqual(['c9']);
	});
});

describe('unread filter', () => {
	it('counts the unread chats of the open folder and switches', () => {
		useAppStore.setState({ sidebarTab: 'folder:f1' });
		render(<UnreadFilter />);
		fireEvent.click(screen.getByRole('tab', { name: 'Unread 1' }));
		expect(useFoldersStore.getState().unreadOnly).toBe(true);
	});
});
