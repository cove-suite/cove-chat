import { lazy, Suspense, useEffect, useMemo, useState, type Dispatch, type DragEvent, type ReactNode, type RefObject, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconArrowDown, IconArrowUp, IconChat, IconCheck, IconCheckCircle, IconEdit, IconFolder, IconHash, IconList, IconPlus, IconTrash } from '@cove-suite/icons';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger, CountBadge } from '@cove-suite/ui';

import i18n from '@/i18n';
import { MacLightsSpacer } from '@/domains/desktop/components/mac-drag-region';
import { isMacDesktop } from '@/domains/desktop/utils/is-mac-desktop';
import { selectVisibleChannels } from '@/domains/channels/utils/channel-list';
import { useAppStore, useAuthStore, useChannelStore } from '@/store/store';
import { onWS } from '@/ws';
import type { SidebarTab } from '@/store/app.slice';
import { cn } from '@/lib/utils';
import type { Channel } from '@/types/api';
import { applyServerFolders, commitFolders, loadFolders, markRead, markUnread, ownFolders } from '../api/folders';
import { useFoldersStore, type Folder } from '../store/folders.store';
import { editFolder, MAX_FOLDER_CHATS, MAX_FOLDERS, moveFolder, stepTarget, unreadChats } from '../utils/folders';
import { CHAT_DRAG_TYPE, FOLDER_DRAG_TYPE } from '../utils/drag';
import { folderIcon } from './folder-icons';
import { deleteFolder } from './delete-folder';

const FolderEditor = lazy(() => import('./folder-editor'));

const BUILT_IN = [
	{ id: 'all', icon: IconList, label: 'folders.all' },
	{ id: 'dms', icon: IconChat, label: 'folders.direct' },
	{ id: 'channels', icon: IconHash, label: 'folders.groups' },
] as const;

const select = (tab: SidebarTab) => useAppStore.getState().setSidebarTab(tab);

function openNewFolder(chatId?: string) {
	if (useFoldersStore.getState().folders.length >= MAX_FOLDERS) {
		toast.error(i18n.t('folders.limit_folders'));
		return;
	}
	useFoldersStore.setState({ editor: { chatId } });
}

/** Adds a chat to a folder; says so when the folder is full. */
function addChat(folder: Folder, chatId: string) {
	if (folder.channel_ids.includes(chatId)) return;
	if (folder.channel_ids.length >= MAX_FOLDER_CHATS) {
		toast.error(i18n.t('folders.limit_chats'));
		return;
	}
	void commitFolders(editFolder(folder.id, {}, [chatId]));
}

/** The tabs and folders with their badges, and which one is selected. A missing folder counts as "All". */
function useTabs() {
	const { t } = useTranslation();
	const channels = useChannelStore((s) => s.channels);
	const folders = useFoldersStore((s) => s.folders);
	const activeTab = useAppStore((s) => s.sidebarTab);
	const builtIn = BUILT_IN.map(({ id, icon, label }) => ({ id: id as SidebarTab, icon, name: t(label), count: unreadChats(channels, id), folder: undefined as Folder | undefined }));
	const own = folders.map((folder) => ({
		id: `folder:${folder.id}` as SidebarTab,
		icon: folderIcon(folder.icon),
		name: folder.name,
		count: unreadChats(channels, folder),
		folder: folder as Folder | undefined,
	}));
	const tabs = [...builtIn, ...own];
	const selected = tabs.some((tab) => tab.id === activeTab) ? activeTab : 'all';
	return { builtIn, own, tabs, selected, folders };
}

/** What is being dragged: the folder (none for a chat) and the folder under the pointer. */
type Drag = { from?: string; over?: string };

const DRAG_LOOK =
	'data-[dragging]:opacity-40 data-[drop=into]:bg-primary/25 before:pointer-events-none before:absolute before:hidden before:rounded-full before:bg-primary data-[drop=after]:before:block data-[drop=before]:before:block';

/** Dragging folders to reorder them, and chats onto them. The context menu does the same without dragging. */
function folderDrag(folder: Folder, drag: Drag, setDrag: Dispatch<SetStateAction<Drag>>) {
	const drop = () => {
		if (drag.over !== folder.id) return undefined;
		if (!drag.from) return 'into';
		if (drag.from === folder.id) return undefined;
		const { folders } = useFoldersStore.getState();
		return folders.findIndex((f) => f.id === drag.from) < folders.findIndex((f) => f.id === folder.id) ? 'after' : 'before';
	};
	const accepts = (e: DragEvent) => e.dataTransfer.types.includes(CHAT_DRAG_TYPE) || e.dataTransfer.types.includes(FOLDER_DRAG_TYPE);
	const hover = (e: DragEvent) => {
		if (!accepts(e)) return;
		e.preventDefault();
		if (drag.over !== folder.id) setDrag((d) => ({ ...d, over: folder.id }));
	};
	return {
		draggable: true,
		'data-drop': drop(),
		'data-dragging': drag.from === folder.id || undefined,
		onDragStart: (e: DragEvent) => {
			e.dataTransfer.setData(FOLDER_DRAG_TYPE, folder.id);
			e.dataTransfer.effectAllowed = 'move' as const;
			setDrag({ from: folder.id });
		},
		onDragEnter: hover,
		onDragOver: hover,
		onDragEnd: () => setDrag({}),
		onDragLeave: (e: DragEvent) => {
			// Moving between the icon and the label is not leaving.
			if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag((d) => (d.over === folder.id ? { from: d.from } : d));
		},
		onDrop: (e: DragEvent) => {
			e.preventDefault();
			setDrag({});
			const chatId = e.dataTransfer.getData(CHAT_DRAG_TYPE);
			if (chatId) {
				addChat(folder, chatId);
				return;
			}
			const moved = e.dataTransfer.getData(FOLDER_DRAG_TYPE);
			const { folders } = useFoldersStore.getState();
			const from = folders.findIndex((f) => f.id === moved);
			const to = folders.findIndex((f) => f.id === folder.id);
			if (from < 0 || from === to) return;
			// Dragged downwards it lands after the target, upwards before it.
			void commitFolders(moveFolder(moved, from < to ? (folders[to + 1]?.id ?? null) : folder.id));
		},
	};
}

function FolderActions({ folder, horizontal, children }: { folder: Folder; horizontal?: boolean; children: ReactNode }) {
	const { t } = useTranslation();
	const folders = useFoldersStore((s) => s.folders);
	const index = folders.findIndex((f) => f.id === folder.id);
	const move = (step: -1 | 1) => void commitFolders(moveFolder(folder.id, stepTarget(folders, index, step)));
	return (
		<ContextMenu dir={document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr'}>
			<ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
			<ContextMenuContent className="border-border bg-popover text-foreground">
				<ContextMenuItem onSelect={() => useFoldersStore.setState({ editor: { id: folder.id } })} className="cursor-pointer gap-2">
					<IconEdit className="h-4 w-4" />
					<span>{t('folders.edit')}</span>
				</ContextMenuItem>
				{index > 0 && (
					<ContextMenuItem onSelect={() => move(-1)} className="cursor-pointer gap-2">
						<IconArrowUp className={cn('h-4 w-4', horizontal && '-rotate-90 rtl:rotate-90')} />
						<span>{t(horizontal ? 'folders.move_earlier' : 'folders.move_up')}</span>
					</ContextMenuItem>
				)}
				{index < folders.length - 1 && (
					<ContextMenuItem onSelect={() => move(1)} className="cursor-pointer gap-2">
						<IconArrowDown className={cn('h-4 w-4', horizontal && '-rotate-90 rtl:rotate-90')} />
						<span>{t(horizontal ? 'folders.move_later' : 'folders.move_down')}</span>
					</ContextMenuItem>
				)}
				<ContextMenuSeparator className="bg-border" />
				<ContextMenuItem onSelect={() => deleteFolder(folder)} className="cursor-pointer gap-2 text-destructive focus:bg-destructive/10 focus:text-destructive">
					<IconTrash className="h-4 w-4" />
					<span>{t('folders.delete_folder')}</span>
				</ContextMenuItem>
			</ContextMenuContent>
		</ContextMenu>
	);
}

/** Wide screens: the rail with a label under every icon, folders below the three tabs and "New" at the end. */
export function FolderRail() {
	const { t } = useTranslation();
	const { builtIn, own, selected } = useTabs();
	const [drag, setDrag] = useState<Drag>({});

	const button = (tab: (typeof builtIn)[number]) => {
		const Icon = tab.icon;
		return (
			<button
				key={tab.id}
				type="button"
				onClick={() => select(tab.id)}
				aria-current={selected === tab.id || undefined}
				aria-label={tab.count ? `${tab.name}, ${t('folders.unread_n', { count: tab.count })}` : tab.name}
				title={tab.name}
				{...(tab.folder ? folderDrag(tab.folder, drag, setDrag) : {})}
				className={cn(
					'relative flex w-[60px] shrink-0 cursor-pointer flex-col items-center gap-0.5 rounded-md px-0.5 py-1.5 transition-colors',
					'focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
					tab.folder && DRAG_LOOK,
					'before:inset-x-1 before:h-0.5 data-[drop=after]:before:-bottom-[3px] data-[drop=before]:before:-top-[3px]',
					selected === tab.id ? 'bg-primary/15 text-link' : 'text-muted-foreground hover:bg-hover-card hover:text-foreground',
				)}
			>
				<Icon size={20} />
				<span className="line-clamp-2 w-full break-words text-center text-[11px] font-medium leading-tight">{tab.name}</span>
				{tab.count > 0 && (
					<CountBadge count={tab.count} tone="brand" className="pointer-events-none absolute start-[calc(50%+10px)] top-0 text-[10px]" />
				)}
			</button>
		);
	};

	return (
		<div
			data-marker-group
			className={cn(
				'flex shrink-0 select-none flex-col items-center gap-1 overflow-y-auto border-e border-border/50 bg-secondary pb-3 [scrollbar-width:none]',
				isMacDesktop() ? 'w-[72px] pt-0' : 'w-[68px] pt-3',
			)}
		>
			<MacLightsSpacer height={38} />
			{builtIn.map(button)}
			<div className="my-1 h-px w-8 shrink-0 bg-border" />
			{own.map((tab) => (
				<FolderActions key={tab.id} folder={tab.folder!}>
					{button(tab)}
				</FolderActions>
			))}
			<button
				type="button"
				onClick={() => openNewFolder()}
				aria-label={t('folders.new_folder')}
				title={t('folders.new_folder')}
				className="flex w-[60px] shrink-0 cursor-pointer flex-col items-center gap-0.5 rounded-md py-1.5 text-muted-foreground transition-colors hover:bg-hover-card hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
			>
				<IconPlus size={20} />
				<span className="w-full break-words text-center text-[11px] font-medium leading-tight">{t('folders.new')}</span>
			</button>
		</div>
	);
}

const underline = (active: boolean) =>
	cn(
		'flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 text-sm font-medium transition-colors',
		'focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-primary',
		active ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
	);

/** Narrow screens: one scrollable row of tabs. */
export function FolderTabs() {
	const { tabs, selected } = useTabs();
	const [drag, setDrag] = useState<Drag>({});

	useEffect(() => {
		document.querySelector('[data-folder-tab][aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
	}, [selected]);

	return (
		<div role="tablist" className="flex w-full shrink-0 select-none overflow-x-auto border-b border-border/50 bg-secondary px-2 [scrollbar-width:none]">
			{tabs.map((tab) => {
				const button = (
					<button
						key={tab.id}
						type="button"
						role="tab"
						data-folder-tab
						aria-selected={selected === tab.id}
						onClick={() => select(tab.id)}
						{...(tab.folder ? folderDrag(tab.folder, drag, setDrag) : {})}
						className={cn(underline(selected === tab.id), 'relative px-3 py-2.5', tab.folder && DRAG_LOOK, 'before:inset-y-1.5 before:w-0.5 data-[drop=after]:before:end-0 data-[drop=before]:before:start-0')}
					>
						<span>{tab.name}</span>
						{tab.count > 0 && <CountBadge count={tab.count} tone="brand" />}
					</button>
				);
				return tab.folder ? (
					<FolderActions key={tab.id} folder={tab.folder} horizontal>
						{button}
					</FolderActions>
				) : (
					button
				);
			})}
		</div>
	);
}

/** "All" and "Unread n" above the chat list, for the tab or folder that is open. */
export function UnreadFilter() {
	const { t } = useTranslation();
	const channels = useChannelStore((s) => s.channels);
	const unreadOnly = useFoldersStore((s) => s.unreadOnly);
	const activeTab = useAppStore((s) => s.sidebarTab);
	const folders = useFoldersStore((s) => s.folders);
	const count = useMemo(() => {
		const only = folders.find((f) => activeTab === `folder:${f.id}`)?.channel_ids;
		const tab = activeTab === 'dms' || activeTab === 'channels' ? activeTab : 'all';
		return selectVisibleChannels({ channels, tab, query: '', displayName: () => '', only, unreadOnly: true }).length;
	}, [channels, folders, activeTab]);

	return (
		<div role="tablist" aria-label={t('folders.unread')} className="flex w-full shrink-0 gap-4 px-4">
			{[false, true].map((value) => (
				<button
					key={String(value)}
					type="button"
					role="tab"
					aria-selected={unreadOnly === value}
					onClick={() => useFoldersStore.setState({ unreadOnly: value })}
					className={cn(underline(unreadOnly === value), 'py-1.5')}
				>
					{!value ? t('folders.all') : count ? t('folders.unread_n', { count }) : t('folders.unread')}
				</button>
			))}
		</div>
	);
}

const SWIPE_PX = 70;

/**
 * Loads the folders (again after a reconnect), holds the editor, and on narrow screens changes tab when the chat list
 * is swiped sideways.
 */
export function FolderHost({ swipeArea }: { swipeArea?: RefObject<HTMLElement | null> }) {
	const connected = useAppStore((s) => s.wsState === 'connected');
	const editor = useFoldersStore((s) => s.editor);

	const userId = useAuthStore((s) => s.user?.id ?? '');

	// Updates from other sessions; what was missed while this was not mounted or offline comes with the load.
	useEffect(() => onWS('folders_update', applyServerFolders), []);
	useEffect(() => {
		ownFolders(userId);
		void loadFolders();
	}, [userId, connected]);

	useEffect(() => {
		const area = swipeArea?.current;
		if (!area) return;
		let start: { x: number; y: number } | null = null;
		const down = (e: TouchEvent) => {
			const inTabs = (e.target as Element).closest?.('[role="tablist"]');
			start = e.touches.length === 1 && !inTabs ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
		};
		const up = (e: TouchEvent) => {
			if (!start) return;
			const dx = e.changedTouches[0].clientX - start.x;
			const dy = e.changedTouches[0].clientY - start.y;
			start = null;
			if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < 2 * Math.abs(dy)) return;
			const ids: SidebarTab[] = ['all', 'dms', 'channels', ...useFoldersStore.getState().folders.map((f) => `folder:${f.id}` as const)];
			const forward = (dx < 0) !== (document.documentElement.dir === 'rtl');
			const at = Math.max(0, ids.indexOf(useAppStore.getState().sidebarTab));
			const next = ids[at + (forward ? 1 : -1)];
			if (next) select(next);
		};
		area.addEventListener('touchstart', down, { passive: true });
		area.addEventListener('touchend', up, { passive: true });
		return () => {
			area.removeEventListener('touchstart', down);
			area.removeEventListener('touchend', up);
		};
	}, [swipeArea]);

	if (!editor) return null;
	return (
		<Suspense fallback={null}>
			<FolderEditor key={editor.id ?? 'new'} {...editor} />
		</Suspense>
	);
}

/** The folder entries of a chat's context menu. */
export function FolderMenuItems({ ch }: { ch: Channel }) {
	const { t } = useTranslation();
	const folders = useFoldersStore((s) => s.folders);
	const unread = (ch.unread_count ?? 0) > 0 || !!ch.marked_unread;

	return (
		<>
			<ContextMenuItem onSelect={() => (unread ? markRead(ch.id) : void markUnread(ch.id))} className="cursor-pointer gap-2">
				<IconCheckCircle className="h-4 w-4" />
				<span>{t(unread ? 'folders.mark_read' : 'folders.mark_unread')}</span>
			</ContextMenuItem>
			<ContextMenuSub>
				<ContextMenuSubTrigger className="cursor-pointer gap-2">
					<IconFolder className="h-4 w-4" />
					<span>{t('folders.add_to')}</span>
				</ContextMenuSubTrigger>
				<ContextMenuSubContent className="max-h-80 w-48 overflow-y-auto border-border bg-popover text-foreground">
					{folders.map((folder) => {
						const Icon = folderIcon(folder.icon);
						const inIt = folder.channel_ids.includes(ch.id);
						return (
							<ContextMenuItem
								key={folder.id}
								role="menuitemcheckbox"
								aria-checked={inIt}
								onSelect={() => (inIt ? void commitFolders(editFolder(folder.id, {}, [], [ch.id])) : addChat(folder, ch.id))}
								className="cursor-pointer gap-2"
							>
								<Icon className="h-4 w-4 shrink-0" />
								<span className="min-w-0 flex-1 truncate">{folder.name}</span>
								{inIt && <IconCheck className="h-4 w-4 shrink-0" />}
							</ContextMenuItem>
						);
					})}
					{folders.length > 0 && <ContextMenuSeparator className="bg-border" />}
					<ContextMenuItem onSelect={() => openNewFolder(ch.id)} className="cursor-pointer gap-2">
						<IconPlus className="h-4 w-4" />
						<span>{t('folders.new_folder')}</span>
					</ContextMenuItem>
				</ContextMenuSubContent>
			</ContextMenuSub>
		</>
	);
}
