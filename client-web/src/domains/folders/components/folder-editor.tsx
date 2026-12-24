import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Checkbox, FormField, Input } from '@cove-suite/ui';

import { ModalShell } from '@/components/modal-shell';
import { Avatar, ChannelAvatar, SavedAvatar } from '@/components/Avatar';
import { EmojiText } from '@/domains/emoji/components/emoji';
import { useAuthStore, useChannelStore, getChannelDisplayName } from '@/store/store';
import { isDirectMessage, isSavedChannel } from '@/utils/channel';
import { foldForSearch } from '@/utils/search';
import { cn } from '@/lib/utils';
import type { Channel } from '@/types/api';
import { commitFolders } from '../api/folders';
import { useFoldersStore } from '../store/folders.store';
import { editFolder, insertFolder, MAX_FOLDER_CHATS, MAX_FOLDER_NAME, newFolderId } from '../utils/folders';
import { FOLDER_ICONS, type FolderIcon } from './folder-icons';
import { deleteFolder } from './delete-folder';

const close = () => useFoldersStore.setState({ editor: null });

function ChatAvatar({ ch, userId }: { ch: Channel; userId: string }) {
	if (isSavedChannel(ch)) return <SavedAvatar size={30} />;
	if (!isDirectMessage(ch)) return <ChannelAvatar id={ch.id} name={ch.name} avatarId={ch.avatar_id} size={30} />;
	const other = ch.members.find((m) => m !== userId) || ch.id;
	return <Avatar userId={other} avatarId={ch.member_avatars?.[other]} size={30} />;
}

/** The one dialog for a new folder and for editing one. */
export default function FolderEditor({ id, chatId }: { id?: string; chatId?: string }) {
	const { t } = useTranslation();
	const userId = useAuthStore((s) => s.user?.id ?? '');
	const channels = useChannelStore((s) => s.channels);
	// As it was when the dialog opened: saving sends only what was changed here.
	const [folder] = useState(() => useFoldersStore.getState().folders.find((f) => f.id === id));
	const [name, setName] = useState(folder?.name ?? '');
	const [icon, setIcon] = useState(folder?.icon ?? 'folder');
	const [chosen, setChosen] = useState(() => new Set(folder?.channel_ids ?? (chatId ? [chatId] : [])));
	const [search, setSearch] = useState('');

	const chats = useMemo(
		() => channels.map((ch) => ({ ch, label: getChannelDisplayName(ch, userId) })),
		[channels, userId],
	);
	const needle = foldForSearch(search);
	const found = chats.filter((c) => foldForSearch(c.label).includes(needle));
	const count = chats.filter((c) => chosen.has(c.ch.id)).length;

	const toggle = (chat: string) =>
		setChosen((old) => {
			const next = new Set(old);
			if (!next.delete(chat) && next.size < MAX_FOLDER_CHATS) next.add(chat);
			return next;
		});

	const save = (e: FormEvent) => {
		e.preventDefault();
		const trimmed = name.trim();
		if (!trimmed) return;
		if (folder) {
			const added = [...chosen].filter((c) => !folder.channel_ids.includes(c));
			const removed = folder.channel_ids.filter((c) => !chosen.has(c));
			void commitFolders(editFolder(folder.id, { name: trimmed, icon }, added, removed));
		} else {
			void commitFolders(insertFolder({ id: newFolderId(), name: trimmed, icon, channel_ids: [...chosen] }));
		}
		close();
	};

	return (
		<ModalShell
			open
			onOpenChange={(open) => !open && close()}
			title={t(folder ? 'folders.edit_folder' : 'folders.new_folder')}
			footer={
				<div className="flex w-full items-center gap-2">
					{folder && (
						<Button
							variant="ghost"
							className="text-destructive hover:bg-destructive/10 hover:text-destructive"
							onClick={() => {
								close();
								deleteFolder(folder);
							}}
						>
							{t('folders.delete_folder')}
						</Button>
					)}
					<Button variant="ghost" className="ms-auto" onClick={close}>
						{t('folders.cancel')}
					</Button>
					<Button type="submit" form="folder-editor" disabled={!name.trim()}>
						{t('folders.save')}
					</Button>
				</div>
			}
		>
			<form id="folder-editor" onSubmit={save} className="flex flex-col gap-4">
				<FormField label={t('folders.name')}>
					{(control) => <Input {...control} value={name} maxLength={MAX_FOLDER_NAME} onChange={(e) => setName(e.target.value)} dir="auto" />}
				</FormField>
				<div>
					<div className="mb-1.5 text-sm font-medium">{t('folders.icon')}</div>
					<div role="radiogroup" aria-label={t('folders.icon')} className="flex flex-wrap gap-1">
						{(Object.keys(FOLDER_ICONS) as FolderIcon[]).map((key) => {
							const Icon = FOLDER_ICONS[key];
							return (
								<button
									key={key}
									type="button"
									role="radio"
									aria-checked={icon === key}
									aria-label={t(`folders.icons.${key}`)}
									title={t(`folders.icons.${key}`)}
									onClick={() => setIcon(key)}
									className={cn(
										'flex h-9 w-9 cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
										icon === key ? 'bg-primary/15 text-link' : 'text-muted-foreground hover:bg-hover-card hover:text-foreground',
									)}
								>
									<Icon size={18} />
								</button>
							);
						})}
					</div>
				</div>
				<div className="flex flex-col gap-2">
					<div className="flex items-center justify-between text-sm">
						<span className="font-medium">{t('folders.chats')}</span>
						<span className="text-muted-foreground">{t('folders.chosen', { count })}</span>
					</div>
					<Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('folders.search')} aria-label={t('folders.search')} />
					<div className="h-56 overflow-y-auto">
						{found.map(({ ch, label }) => (
							<label key={ch.id} className="flex cursor-pointer items-center gap-3 rounded-md px-1.5 py-1.5 hover:bg-accent/50">
								<ChatAvatar ch={ch} userId={userId} />
								<span className="min-w-0 flex-1 truncate text-sm">
									<EmojiText text={label} em={1.25} />
								</span>
								<Checkbox checked={chosen.has(ch.id)} onCheckedChange={() => toggle(ch.id)} />
							</label>
						))}
						{found.length === 0 && <p className="py-3 text-center text-sm text-muted-foreground">{t('folders.no_chats')}</p>}
					</div>
				</div>
			</form>
		</ModalShell>
	);
}
