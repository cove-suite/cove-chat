import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconChevronLeft, IconHeadphones, IconUserMinus } from '@cove-suite/icons';
import { Button, ContextMenuItem, ContextMenuSeparator } from '@cove-suite/ui';

import { Avatar } from '@/components/Avatar';
import { ConfirmModal } from '@/components/ConfirmModal';
import { VoiceCallStage } from '@/components/Voice/VoiceCallStage';
import { VoiceChatPanel } from '@/components/Voice/VoiceChatPanel';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useVoiceChat } from '@/hooks/useVoiceChat';
import { cn } from '@/lib/utils';
import { useAppStore, useAuthStore } from '@/store/store';
import { useVoiceStore } from '@/store/voiceStore';
import { ROOM_ID } from './lazy';
import { closeRoom, openRoom, removeFromRoom, roomChannel, useRoomStore, type RoomPerson } from './store';

export type RoomProps =
	/** The first row of the chat list. */
	| { part: 'row'; collapsed: boolean }
	/** The call in the place of a chat. */
	| { part: 'view' }
	/** The floating call panel, while something else is on screen. */
	| { part: 'panel'; members: string[] };

export default function Room(props: RoomProps) {
	if (props.part === 'row') return <RoomRow collapsed={props.collapsed} />;
	if (props.part === 'view') return <RoomView />;
	return <RoomPanel members={props.members} />;
}

/** The pseudo chat of the call views, with "Remove" in the tile menu for moderators and above. */
function useRoomChannel() {
	const { t } = useTranslation();
	const people = useRoomStore((s) => s.people);
	const me = useAuthStore((s) => s.user);
	const moderator = !!me?.server_role;
	return useMemo(
		() => ({
			...roomChannel(people),
			tileMenu: (userId: string) => {
				const person = people.find((p) => p.user_id === userId);
				if (!moderator || !person) return null;
				return (
					<>
						<ContextMenuSeparator className="bg-border" />
						<ContextMenuItem onClick={() => useRoomStore.setState({ removing: person })} className="cursor-pointer text-destructive">
							<IconUserMinus className="me-2 h-4 w-4" />
							{t('room.remove')}
						</ContextMenuItem>
					</>
				);
			},
		}),
		[people, moderator, t],
	);
}

function RemoveConfirm() {
	const { t } = useTranslation();
	const person = useRoomStore((s) => s.removing);
	if (!person) return null;
	const remove = ({ user_id }: RoomPerson) =>
		removeFromRoom(user_id).catch((err: unknown) =>
			toast.error(t(err instanceof Error ? err.message : '', { defaultValue: t('errors.unknown') })),
		);
	return (
		<ConfirmModal
			isOpen
			variant="danger"
			title={t('room.remove_title', { name: person.username })}
			message={t('room.remove_hint')}
			confirmText={t('room.remove')}
			onConfirm={() => void remove(person)}
			onClose={() => useRoomStore.setState({ removing: null })}
		/>
	);
}

function RoomView() {
	const { t } = useTranslation();
	const channel = useRoomChannel();
	const isMobile = useMediaQuery('(max-width: 768px)');
	const inRoom = useVoiceStore((s) => s.activeChannelId === ROOM_ID);
	const count = useRoomStore((s) => s.people.length);

	useEffect(() => {
		if (!inRoom) closeRoom();
	}, [inRoom]);

	if (!inRoom) return null;
	return (
		<div className="flex min-h-0 flex-1 flex-col bg-popover">
			<div className="flex h-14 shrink-0 select-none items-center gap-3 border-b border-border px-4">
				{isMobile && (
					<button type="button" onClick={closeRoom} aria-label={t('room.back')} className="-ms-2 rounded-lg p-1">
						<IconChevronLeft size={26} className="rtl:rotate-180" />
					</button>
				)}
				<IconHeadphones size={18} className="shrink-0 text-muted-foreground" />
				<h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{t('room.title')}</h2>
				<span className="text-xs text-muted-foreground">{t('room.people', { count: Math.max(count, 1) })}</span>
			</div>
			<VoiceCallStage channel={channel} fill />
			<RemoveConfirm />
		</div>
	);
}

function RoomPanel({ members }: { members: string[] }) {
	const channel = useRoomChannel();
	const viewing = useAppStore((s) => s.roomOpen);
	if (viewing) return null;
	return (
		<>
			<VoiceChatPanel channel={channel} members={members} onReturnToChat={openRoom} />
			<RemoveConfirm />
		</>
	);
}

function RoomRow({ collapsed }: { collapsed: boolean }) {
	const { t, i18n } = useTranslation();
	const people = useRoomStore((s) => s.people);
	const inRoom = useVoiceStore((s) => s.activeChannelId === ROOM_ID);
	const viewing = useAppStore((s) => !!s.roomOpen);
	const { startCall } = useVoiceChat();
	const join = async () => {
		await startCall(ROOM_ID);
		if (useVoiceStore.getState().activeChannelId === ROOM_ID) openRoom();
	};
	const names = people.map((p) => p.username);
	const who = names.length ? new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(names) : t('room.nobody');
	const icon = (
		<span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-link">
			<IconHeadphones className="h-5 w-5" />
		</span>
	);

	if (collapsed) {
		return (
			<button
				type="button"
				onClick={() => (inRoom ? openRoom() : void join())}
				title={`${t('room.title')}: ${who}`}
				aria-label={inRoom ? t('room.title') : `${t('room.join')}: ${t('room.title')}`}
				className="flex justify-center rounded-md p-1.5 hover:bg-accent/50"
			>
				{icon}
			</button>
		);
	}

	const text = (
		<>
			{icon}
			<span className="flex min-w-0 flex-1 flex-col text-start">
				<span className="truncate text-[14px] font-medium text-foreground">{t('room.title')}</span>
				<span className="truncate text-xs text-muted-foreground">{who}</span>
			</span>
			{people.length > 0 && (
				<span className="flex shrink-0 -space-x-1.5 rtl:space-x-reverse" aria-hidden="true">
					{people.slice(0, 3).map((p) => (
						<Avatar key={p.user_id} userId={p.user_id} avatarId={p.avatar_id} size={22} className="ring-2 ring-popover" />
					))}
				</span>
			)}
		</>
	);
	return (
		<div className="mb-1 border-b border-border/60 pb-1">
			<div className={cn('flex w-full items-center rounded-md', inRoom && 'hover:bg-accent/50', viewing && 'bg-accent')}>
				{inRoom ? (
					<button type="button" onClick={openRoom} className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2">
						{text}
					</button>
				) : (
					<div className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2">
						{text}
						<Button size="sm" variant={people.length ? 'default' : 'outline'} onClick={() => void join()}>
							{t('room.join')}
						</Button>
					</div>
				)}
			</div>
		</div>
	);
}
