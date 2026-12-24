import React, { useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconLoader, IconUsers } from '@cove-suite/icons';

import { Card } from '@cove-suite/ui';
import { APIError, NetworkError } from '@/api/client';
import { useBubble, useClaimBubble } from '@/domains/messages/components/bubble-context';
import { ChannelAvatar } from '@/components/Avatar';
import { useGetInvitePreview, useJoinInvite } from '@/domains/channels/hooks/use-invite';
import { cn } from '@/lib/utils';
import { useChannelStore } from '@/store/store';
import type { Channel } from '@/types/api';

const HAIRLINE = 'border-t border-[color:color-mix(in_srgb,currentColor_16%,transparent)]';
const ACTION =
	'flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 px-2 py-1.5 text-[14px] font-semibold text-link hover:bg-[color-mix(in_srgb,currentColor_10%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-current disabled:cursor-default disabled:opacity-75';
const SKELETON = 'animate-pulse rounded bg-[color-mix(in_srgb,currentColor_12%,transparent)] motion-reduce:animate-none';
/** Answers that mean the code itself is no good; anything else may work on a second try. */
const DEAD_INVITE = [400, 404, 410];

/** The dashed circle that stands in for the picture when there is no channel to show. */
const NoChannel = () => (
	<span className="flex size-[42px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-dashed border-current opacity-70" aria-hidden>
		<IconUsers size={20} />
	</span>
);

interface RowProps {
	avatar: ReactNode;
	title: ReactNode;
	subline: ReactNode;
	time: ReactNode;
}

/** Picture, then the name (with the time at its end) over one muted line. */
const Row = ({ avatar, title, subline, time }: RowProps) => (
	<div className="flex items-center gap-3">
		{avatar}
		<div className="min-w-0 flex-1">
			<div className="flex items-baseline gap-2">
				<div className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-5">{title}</div>
				{time && <span className="flex shrink-0 items-center gap-1 text-[11px] leading-5 opacity-80">{time}</span>}
			</div>
			<div className="w-fit max-w-full break-words text-[13px] leading-5 opacity-70">{subline}</div>
		</div>
	</div>
);

/** The flat full-width action under a hairline. */
const ActionRow = ({ children }: { children: ReactNode }) => <div className={cn('-mx-[var(--bubble-px,14px)] -mb-[var(--bubble-py,10px)] mt-2.5', HAIRLINE)}>{children}</div>;

interface JoinPreviewProps {
	inviteCode: string;
	/** Called after joining or opening, with the channel that is now in the user's list (if found). */
	onDone?: (channel: Channel | undefined) => void;
	/** In a bubble, the message text sits above the card: a hairline separates them and the text carries the time. */
	underText?: boolean;
	/** Called when this server does not know the code: the link may be for another server, so its text should be shown. */
	onDead?: () => void;
	/** The message was edited; said beside the time when the card carries it. */
	edited?: boolean;
}

/**
 * Invite card: shows the channel behind an invite code (name, avatar, member count) and lets the
 * user join, or open it when they already belong. Inside a message bubble the bubble is the card;
 * elsewhere it has its own frame.
 *
 * @param inviteCode - The code from a `/join/<code>` link.
 * @param onDone - Notified once the user has joined or chosen to open the channel.
 */
export const JoinPreview: React.FC<JoinPreviewProps> = ({ inviteCode, onDone, onDead, underText = false, edited = false }) => {
	const { t } = useTranslation();
	const bubble = useBubble();
	const ownsTime = !!bubble && !underText;
	useClaimBubble(ownsTime ? bubble : null, 'inline');
	const refreshChannels = useChannelStore((state) => state.refreshChannels);
	const setActiveChannel = useChannelStore((state) => state.setActiveChannel);
	const preview = useGetInvitePreview(inviteCode);
	const join = useJoinInvite();
	const dead = !preview.data && preview.error instanceof APIError && DEAD_INVITE.includes(preview.error.status);
	useEffect(() => {
		if (dead) onDead?.();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [dead]);

	const openChannel = async (id: string) => {
		await refreshChannels();
		const channel = useChannelStore.getState().channels.find((c) => c.id === id);
		if (channel) setActiveChannel(channel);
		onDone?.(channel);
	};

	const handleJoin = async () => {
		try {
			const joined = await join.mutateAsync(inviteCode);
			await openChannel(joined.id);
		} catch {
			// Surfaced below through join.error.
		}
	};

	const time = ownsTime ? (
		<>
			{edited && <span>{t('chat.edited')}</span>}
			{bubble.time}
		</>
	) : null;

	const frame = (children: ReactNode) =>
		bubble ? (
			<div data-testid="invite-card" className={cn('text-start', underText && cn('-mx-[var(--bubble-px,14px)] mt-2.5 px-[var(--bubble-px,14px)] pt-[11px]', HAIRLINE))}>
				<div className="flex w-[272px] min-w-full max-w-full flex-col">{children}</div>
			</div>
		) : (
			// In a dialog (onDone) the card fills it; in the Rows feed it keeps the bubble card's width.
			<Card data-testid="invite-card" className={cn('flex max-w-full flex-col overflow-hidden px-3.5 py-2.5 text-start', onDone ? 'w-full' : 'mt-2 w-[300px]')}>
				{children}
			</Card>
		);

	if (preview.isLoading) {
		return frame(
			<div role="status" aria-label={t('channel.invite.preview.loading')}>
				<Row
					avatar={<span className={cn('size-[42px] shrink-0 !rounded-full', SKELETON)} />}
					title={<span className={cn('my-1 block h-3 w-32 max-w-full', SKELETON)} />}
					subline={<span className={cn('my-1 block h-3 w-44 max-w-full', SKELETON)} />}
					time={time}
				/>
				<ActionRow>
					<div className="h-[42px]" />
				</ActionRow>
			</div>,
		);
	}

	const data = preview.data;
	if (!data) {
		const reason = preview.error instanceof NetworkError ? t('channel.invite.preview.offline') : preview.error?.message;
		return frame(
			<>
				<Row
					avatar={<NoChannel />}
					title={t(dead ? 'channel.invite.preview.expired' : 'channel.invite.preview.unavailable')}
					subline={<span dir="auto">{dead ? t('channel.invite.preview.expired_hint') : reason}</span>}
					time={time}
				/>
				{!dead && (
					<ActionRow>
						<button type="button" data-bubble-action="" className={ACTION} onClick={() => void preview.refetch()}>
							{t('channel.invite.preview.retry')}
						</button>
					</ActionRow>
				)}
			</>,
		);
	}

	return frame(
		<>
			<Row
				avatar={<ChannelAvatar id={data.id} name={data.name} avatarId={data.avatar_id} size={42} />}
				title={<p dir="auto" className="w-fit max-w-full truncate">{data.name}</p>}
				subline={t('channel.invite.preview.group_line', {
					type: t(data.is_private ? 'channel.invite.preview.private' : 'channel.invite.preview.public'),
					members: t('channel.invite.preview.members', { count: data.member_count }),
				})}
				time={time}
			/>

			{data.description && (
				<p dir="auto" className="align-ui-start mt-[9px] line-clamp-3 break-words text-[14px] leading-5">{data.description}</p>
			)}

			{join.error && (
				<p role="alert" className="mt-2 text-[12px] font-medium leading-4 text-destructive">
					{join.error.message || t('channel.invite.preview.join_failed')}
				</p>
			)}

			<ActionRow>
				{data.already_member ? (
					<button type="button" data-bubble-action="" className={ACTION} onClick={() => void openChannel(data.id)}>
						{t('channel.invite.preview.open')}
					</button>
				) : (
					<button type="button" data-bubble-action="" className={ACTION} onClick={() => void handleJoin()} disabled={join.isPending}>
						{join.isPending && <IconLoader size={14} className="animate-spin motion-reduce:animate-none" aria-hidden />}
						{join.isPending ? t('channel.invite.preview.joining') : t('channel.invite.preview.join')}
					</button>
				)}
			</ActionRow>
		</>,
	);
};
