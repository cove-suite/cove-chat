import i18n from '@/i18n';
import { planMessageNotification } from '@/domains/desktop/utils/notify-decision';
import { useWindowVisibilityStore } from '@/domains/desktop/store/window-visibility.store';
import { shouldNotifyForChannel } from '@/domains/channels/utils/chat-prefs';
import { getChannelDisplayName, useAuthStore, useChannelStore } from '@/store/store';
import type { Message } from '@/types/api';
import { playNotificationSound, showBrowserNotification } from '@/utils/notifications';
import { decryptMessage, wsSendReadReceipt } from '@/ws';
import { reminderStringsReady } from './strings/register';
import { parseReminderBody } from './utils/reminder';

/** The chat list line of a `reminder` message. */
export async function reminderPreview(): Promise<string> {
	await reminderStringsReady();
	return i18n.t('reminders.title');
}

/**
 * A reminder arrived in Saved Messages. It is "sent" by the user, but it is the one own message that notifies. The
 * notification names the chat and never quotes the message.
 */
export async function onReminderDue(msg: Message) {
	const plan = planMessageNotification({
		activeChannelId: useChannelStore.getState().activeChannel?.id,
		messageChannelId: msg.channel_id,
		windowHidden: useWindowVisibilityStore.getState().hidden,
		pageVisible: document.visibilityState === 'visible',
		pageFocused: document.hasFocus(),
	});
	const chats = useChannelStore.getState();
	if (plan.viewing) {
		wsSendReadReceipt(msg.channel_id);
		chats.markChannelRead(msg.channel_id, msg.sent_at);
		return;
	}
	chats.incrementUnread(msg.channel_id);
	if (!shouldNotifyForChannel(chats.channels.find((c) => c.id === msg.channel_id), false)) return;
	playNotificationSound('message');
	if (!plan.showPopup) return;
	await reminderStringsReady();
	const target = parseReminderBody(await decryptMessage(msg));
	const channel = useChannelStore.getState().channels.find((c) => c.id === target?.channel_id);
	const body = channel
		? i18n.t('reminders.notify_body', { chat: getChannelDisplayName(channel, useAuthStore.getState().user?.id ?? '') })
		: i18n.t('reminders.notify_generic');
	showBrowserNotification(i18n.t('reminders.title'), body, { kind: 'message', channelId: msg.channel_id, tag: `cove-reminder-${msg.id}` });
}
