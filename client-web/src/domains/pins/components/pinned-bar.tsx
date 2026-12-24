import { memo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Albums } from '@/domains/albums/lazy';
import { Popover, PopoverContent, PopoverTrigger } from '@cove-suite/ui';
import { Avatar } from '@/components/Avatar';
import { IconPinList, IconPinOff } from '@/components/icons/pins';
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { EmojiText } from '@/domains/emoji/components/emoji';
import { useChatSearchDates } from '@/hooks/useChatSearchDates';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { cn } from '@/lib/utils';
import { formatClockTime } from '@/utils/datetime';
import type { Channel } from '@/types/api';
import { usePinActions, usePins } from '../hooks/use-pins';
import { clampPinIndex, nextPinIndex, pinPosition, pinSnippet, type DecryptedPin } from '../utils/pins';

/** How many marks the bar shows at once; with more pins the window slides with the current one. */
const MAX_MARKS = 4;

/** The 32px square button of the bar and the list rows. */
const PIN_BUTTON =
	'flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-muted-foreground hover:bg-foreground/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 active:!transform-none';

/** What a pinned message reads as in the bar and the list: its text, or the name of its kind. */
function usePinLabel() {
	const { t } = useTranslation();
	return (pin: DecryptedPin): ReactNode =>
		pin.message.type === 'file' ? (
			<Albums part="label" parts={[pin.message]} />
		) : (
			<EmojiText text={pinSnippet(pin.message) ?? t(`chat.pins.kind.${pin.message.type}`, { defaultValue: t('chat.pins.kind.other') })} />
		);
}

interface PinnedBarProps {
	channel: Channel;
	/** Scrolls the chat to the message (the same jump search results use). */
	onJump: (messageId: string) => void;
}

/**
 * The bar at the top of a chat that has pinned messages: marks showing where you are, a title and the current pin's
 * snippet. Tapping jumps to that message and moves the bar on to the next older pin (wrapping after the oldest). The
 * end button opens every pin; with a single pin it unpins it, for people who may pin.
 */
export const PinnedBar = memo(function PinnedBar({ channel, onJump }: PinnedBarProps) {
	const { t } = useTranslation();
	const { data: pins = [] } = usePins(channel);
	const { allowed, setPin } = usePinActions(channel);
	const [index, setIndex] = useState(0);
	const [listOpen, setListOpen] = useState(false);
	const isMobile = useMediaQuery('(max-width: 768px)');
	const label = usePinLabel();

	// So that the next pin does not reopen the list by itself.
	if (listOpen && pins.length === 0) setListOpen(false);

	if (pins.length === 0) return null;
	const current = clampPinIndex(index, pins.length);
	const shown = pins[current];
	const { current: number, total } = pinPosition(current, pins.length);
	const firstMark = Math.max(0, Math.min(current - 1, total - MAX_MARKS));

	const listButton = (
		<button
			type="button"
			aria-label={t('chat.pins.all')}
			title={t('chat.pins.all')}
			className={cn(PIN_BUTTON, listOpen && 'bg-foreground/10 text-foreground')}
		>
			<IconPinList size={20} />
		</button>
	);
	const list = (
		<PinnedList
			channel={channel}
			pins={pins}
			onJump={(id) => {
				setListOpen(false);
				onJump(id);
			}}
		/>
	);
	const heading = t('chat.pins.count', { count: total });
	const headingClass = 'flex h-8 items-center px-2 text-[13px] font-semibold text-muted-foreground';

	return (
		<div className="relative z-10 flex h-11 shrink-0 items-center border-b border-border bg-secondary pe-2 transition-colors hover:bg-accent">
			<button
				type="button"
				onClick={() => {
					onJump(shown.message_id);
					setIndex(nextPinIndex(current, pins.length));
				}}
				aria-label={t('chat.pins.jump')}
				className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 pe-2.5 ps-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 active:!transform-none"
			>
				{/* The newest pin (index 0) is the bottom mark. */}
				<span className="flex h-[30px] w-[3px] shrink-0 flex-col-reverse gap-0.5" aria-hidden>
					{pins.slice(firstMark, firstMark + MAX_MARKS).map((p) => (
						<span
							key={p.message_id}
							data-testid="pin-mark"
							data-current={p === shown || undefined}
							className={cn('flex-1 rounded-[2px]', p === shown ? 'bg-link' : 'bg-link/[0.33]')}
						/>
					))}
				</span>
				<span className="min-w-0 flex-1">
					<span className="block truncate text-xs font-semibold leading-4 text-link">
						{total === 1 ? t('chat.pins.title') : t('chat.pins.title_of', { current: number, total })}
					</span>
					<span dir="auto" className="block w-fit max-w-full truncate text-sm leading-[18px] text-foreground">
						{label(shown)}
					</span>
				</span>
			</button>
			{/* An open list keeps its button when unpinning leaves one pin. */}
			{total === 1 && !listOpen ? (
				allowed && (
					<button
						type="button"
						onClick={() => void setPin(shown.message_id, false)}
						aria-label={t('chat.pins.unpin')}
						title={t('chat.pins.unpin')}
						className={PIN_BUTTON}
					>
						<IconPinOff size={20} />
					</button>
				)
			) : isMobile ? (
				<Sheet open={listOpen} onOpenChange={setListOpen}>
					<SheetTrigger asChild>{listButton}</SheetTrigger>
					<SheetContent side="bottom" className="max-h-[70dvh] overflow-y-auto rounded-t-2xl p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
						<SheetTitle className={cn(headingClass, 'pe-10')}>{heading}</SheetTitle>
						<SheetDescription className="sr-only">{t('chat.pins.all')}</SheetDescription>
						{list}
					</SheetContent>
				</Sheet>
			) : (
				<Popover open={listOpen} onOpenChange={setListOpen}>
					<PopoverTrigger asChild>{listButton}</PopoverTrigger>
					<PopoverContent
						align="end"
						sideOffset={12}
						collisionPadding={8}
						aria-label={heading}
						className="max-h-[60vh] w-[380px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-[12px] border-border p-1"
					>
						<h2 className={headingClass}>{heading}</h2>
						{list}
					</PopoverContent>
				</Popover>
			)}
		</div>
	);
});

interface PinnedListProps {
	channel: Channel;
	pins: DecryptedPin[];
	onJump: (messageId: string) => void;
}

/** The rows of every pin: who sent it and when, tap to jump, and unpin for people who may. */
function PinnedList({ channel, pins, onJump }: PinnedListProps) {
	const { t } = useTranslation();
	const { allowed, setPin } = usePinActions(channel);
	const label = usePinLabel();
	const dates = useChatSearchDates();
	const today = new Date().toDateString();
	return (
		<ul>
			{pins.map((p) => {
				const { sender_id: sender, sent_at: sentAt } = p.message;
				return (
					<li key={p.message_id} className="group relative rounded-[8px] hover:bg-accent">
						<button
							type="button"
							onClick={() => onJump(p.message_id)}
							className={cn(
								'flex h-12 w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-2 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 active:!transform-none',
								// Room for the unpin button while it shows.
								allowed && 'group-hover:pe-[50px] group-has-[:focus-visible]:pe-[50px] [@media(hover:none)]:pe-[50px]',
							)}
						>
							<Avatar userId={sender} avatarId={channel.member_avatars?.[sender]} size={32} className="shrink-0" />
							<span className="min-w-0 flex-1">
								<span className="flex items-baseline gap-1.5 text-[13px] leading-[18px]">
									<span dir="auto" className="min-w-0 truncate font-semibold text-foreground">
										{channel.member_names?.[sender] ?? t('chat.unknown_user')}
									</span>
									<span className="shrink-0 text-xs text-muted-foreground">
										<bdi>{new Date(sentAt).toDateString() === today ? formatClockTime(sentAt) : dates.row(sentAt)}</bdi>
									</span>
								</span>
								<span dir="auto" className="block w-fit max-w-full truncate text-sm leading-[18px] text-foreground/[0.86]">
									{label(p)}
								</span>
							</span>
						</button>
						{allowed && (
							<button
								type="button"
								onClick={() => void setPin(p.message_id, false)}
								aria-label={t('chat.pins.unpin')}
								title={t('chat.pins.unpin')}
								className={cn(
									PIN_BUTTON,
									'absolute end-2 top-2 text-foreground opacity-0 group-hover:bg-foreground/10 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 hover:!bg-foreground/15 [@media(hover:none)]:opacity-100',
								)}
							>
								<IconPinOff size={20} />
							</button>
						)}
					</li>
				);
			})}
		</ul>
	);
}
