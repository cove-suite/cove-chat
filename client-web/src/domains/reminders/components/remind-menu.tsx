import { IconCalendarClock } from '@cove-suite/icons';
import { ContextMenuItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';

import { useServerCapabilities } from '@/domains/system/api/use-server-capabilities';
import { saveReminder } from '../hooks/use-reminder-actions';
import { useRemindersStore } from '../store/reminders.store';
import { ChoiceItems } from './choice-items';

/** The "Remind me" submenu of a message menu. */
export function RemindMenu({ channelId, messageId }: { channelId: string; messageId: string }) {
	const { t } = useTranslation();
	const supported = useServerCapabilities().supports('reminders');
	if (!supported) return null;
	const target = { channel_id: channelId, message_id: messageId };
	return (
		<ContextMenuSub>
			<ContextMenuSubTrigger data-testid="menu-remind" className="cursor-pointer gap-3 rounded-md px-3 py-2 text-[14px]">
				<span className="flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden>
					<IconCalendarClock size={16} />
				</span>
				<span className="truncate">{t('reminders.remind_me')}</span>
			</ContextMenuSubTrigger>
			<ContextMenuSubContent className="w-64 rounded-xl border-border/60 bg-popover p-1.5 text-popover-foreground shadow-xl">
				<ChoiceItems
					Item={ContextMenuItem}
					Separator={ContextMenuSeparator}
					onAt={(at) => void saveReminder(target, at)}
					onPick={() => useRemindersStore.setState({ picker: target })}
				/>
			</ContextMenuSubContent>
		</ContextMenuSub>
	);
}
