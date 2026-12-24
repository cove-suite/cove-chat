import { useState } from 'react';
import { IconBell, IconClock, IconTrash } from '@cove-suite/icons';
import { Popover, PopoverContent, PopoverTrigger } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';

import { Avatar } from '@/components/Avatar';
import { EmojiText } from '@/domains/emoji/components/emoji';
import { cn } from '@/lib/utils';
import { useQuoted } from '../hooks/use-quoted';
import { removeReminder } from '../hooks/use-reminder-actions';
import type { Reminder } from '../utils/reminder';
import { whenText } from '../utils/times';
import { goToMessage } from './go-to-message';
import { TimeMenu } from './time-menu';

/** Shown on hover and keyboard focus; always there where nothing can hover. */
const ROW_BUTTON =
	'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground opacity-0 outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100';

function ReminderRow({ item, onClose }: { item: Reminder; onClose: () => void }) {
	const { t, i18n } = useTranslation();
	const quoted = useQuoted(item);
	const at = new Date(item.remind_at);
	const ready = quoted.state === 'ready' ? quoted : null;
	const title =
		ready?.text ?? (quoted.state === 'gone' ? t('reminders.unavailable') : quoted.state === 'failed' ? t('reminders.load_failed') : '…');

	return (
		<li className="group flex items-center gap-1 rounded-lg px-1 hover:bg-accent focus-within:bg-accent" data-testid="reminder-row">
			<button
				type="button"
				aria-disabled={!ready}
				className={cn(
					'flex min-w-0 flex-1 items-center gap-3 rounded-lg px-1 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring',
					ready ? 'cursor-pointer' : 'cursor-default',
				)}
				onClick={() => {
					if (!ready) return;
					onClose();
					goToMessage(ready.channel, item.message_id);
				}}
			>
				{ready ? (
					<Avatar userId={ready.message.sender_id} avatarId={ready.channel.member_avatars?.[ready.message.sender_id]} size={32} />
				) : (
					<span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground" aria-hidden>
						<IconBell size={16} />
					</span>
				)}
				<span className="min-w-0 flex-1">
					<span className="block truncate text-[14px] font-medium" dir="auto">
						<EmojiText text={title} />
					</span>
					<span className="block truncate text-xs text-muted-foreground">{whenText(at, new Date(), t, i18n.language)}</span>
				</span>
			</button>
			<TimeMenu target={{ ...item, initialAt: at }} onPick={onClose}>
				<button type="button" className={ROW_BUTTON} title={t('reminders.change')} aria-label={t('reminders.change')}>
					<IconClock size={17} aria-hidden />
				</button>
			</TimeMenu>
			<button
				type="button"
				className={ROW_BUTTON}
				title={t('reminders.remove')}
				aria-label={t('reminders.remove')}
				onClick={() => void removeReminder(item.id)}
			>
				<IconTrash size={17} aria-hidden />
			</button>
		</li>
	);
}

/** The bar at the top of Saved Messages, shown while there are reminders; it opens the list. */
export function ReminderList({ items }: { items: Reminder[] }) {
	const { t } = useTranslation();
	const [open, setOpen] = useState(false);
	// So that the next reminder does not reopen the list by itself.
	if (open && items.length === 0) setOpen(false);
	if (items.length === 0) return null;
	const count = <span className="ms-auto text-muted-foreground">{items.length}</span>;

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					data-testid="reminders-bar"
					className="relative z-10 flex h-11 w-full shrink-0 cursor-pointer items-center gap-2 border-b border-border bg-secondary px-4 text-[13px] font-semibold outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:!transform-none"
				>
					<IconBell size={16} className="shrink-0 text-accent-brand" aria-hidden />
					<span className="truncate">{t('reminders.list')}</span>
					{count}
				</button>
			</PopoverTrigger>
			<PopoverContent align="start" collisionPadding={8} className="w-[340px] max-w-[calc(100vw-16px)] p-1.5">
				<p className="flex items-center justify-between gap-2 px-2 py-1.5 text-[15px] font-semibold">
					<span className="truncate">{t('reminders.list')}</span>
					<span className="shrink-0 text-[13px] text-muted-foreground">{items.length}</span>
				</p>
				<ul className="max-h-[min(60vh,420px)] overflow-y-auto">
					{items.map((item) => (
						<ReminderRow key={item.id} item={item} onClose={() => setOpen(false)} />
					))}
				</ul>
			</PopoverContent>
		</Popover>
	);
}
