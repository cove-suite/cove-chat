import { IconBell } from '@cove-suite/icons';
import { useTranslation } from 'react-i18next';

import { EmojiText } from '@/domains/emoji/components/emoji';
import { useBubble, useClaimBubble } from '@/domains/messages/components/bubble-context';
import { UnknownMessage } from '@/domains/messages/components/unknown-message';
import { useServerCapabilities } from '@/domains/system/api/use-server-capabilities';
import { cn } from '@/lib/utils';
import type { Channel, Message } from '@/types/api';
import { isSavedChannel } from '@/utils/channel';
import { useQuoted } from '../hooks/use-quoted';
import { parseReminderBody, type ReminderTarget } from '../utils/reminder';
import { goToMessage } from './go-to-message';
import { TimeMenu } from './time-menu';

const ACTION =
	'flex min-h-10 flex-1 cursor-pointer items-center justify-center px-2 py-1.5 text-[14px] font-medium text-link outline-none hover:bg-[color-mix(in_srgb,currentColor_10%,transparent)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';

interface ReminderCardProps {
	msg: Message & { text?: string };
	channel: Channel;
}

/** The body of a `reminder` message: the message it is about, with "Go to message" and "Snooze". */
export function ReminderCard({ msg, channel }: ReminderCardProps) {
	const { supports, isLoaded } = useServerCapabilities();
	// The server only puts reminders into Saved Messages.
	if (!isSavedChannel(channel) || (isLoaded && !supports('reminders'))) return <UnknownMessage />;
	return <Card target={parseReminderBody(msg.text)} snooze={supports('reminders')} />;
}

function Card({ target, snooze }: { target: ReminderTarget | null; snooze: boolean }) {
	const { t } = useTranslation();
	const bubble = useBubble();
	useClaimBubble(bubble, 'inline');
	const quoted = useQuoted(target);

	return (
		<div
			className={cn('flex w-[300px] max-w-full min-w-0 flex-col', !bubble && 'overflow-hidden rounded-xl border border-border bg-card p-3')}
			data-testid="reminder-card"
		>
			<div className="flex items-center gap-2">
				<IconBell size={18} className="shrink-0 text-accent-brand" aria-hidden />
				<p className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-5">{t('reminders.title')}</p>
				<span className="shrink-0 text-[11px] leading-5 opacity-80">{bubble?.time}</span>
			</div>

			{quoted.state === 'ready' ? (
				<div className="mt-2 border-s-[3px] border-link ps-2">
					<p className="truncate text-[13px] font-semibold leading-[18px] text-link" dir="auto">
						{quoted.sender}
					</p>
					<p className="line-clamp-3 break-words text-[15px] leading-5" dir="auto">
						<EmojiText text={quoted.text} />
					</p>
				</div>
			) : quoted.state === 'gone' ? (
				<p className="mt-2 text-sm italic opacity-70">{t('reminders.unavailable')}</p>
			) : quoted.state === 'failed' ? null : (
				<div className="mt-2 h-[38px] animate-pulse rounded-md bg-[color-mix(in_srgb,currentColor_10%,transparent)]" aria-busy="true" />
			)}

			{target && 'channel' in quoted && (
				<div
					className={cn(
						'mt-2.5 flex divide-x divide-[color:color-mix(in_srgb,currentColor_16%,transparent)] border-t border-[color:color-mix(in_srgb,currentColor_16%,transparent)] rtl:divide-x-reverse',
						bubble ? '-mx-[var(--bubble-px,14px)] -mb-[var(--bubble-py,10px)]' : '-mx-3 -mb-3',
					)}
				>
					<button type="button" className={ACTION} onClick={() => goToMessage(quoted.channel, target.message_id)}>
						{t('reminders.go')}
					</button>
					{snooze && (
						<TimeMenu target={target}>
							<button type="button" className={ACTION}>
								{t('reminders.snooze')}
							</button>
						</TimeMenu>
					)}
				</div>
			)}
		</div>
	);
}
