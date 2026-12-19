import { sosStringsReady } from './strings/register';
import { toast } from 'sonner';

import { shouldNotifyForChannel } from '@/domains/channels/utils/chat-prefs';
import { senderFrom } from '@/domains/desktop/utils/sender-avatar';
import { mapPollMessage } from '@/domains/polls/utils/polls';
import i18n from '@/i18n';
import { decryptMessage } from '@/ws';
import { getChannelDisplayName, useAuthStore, useChannelStore } from '@/store/store';
import { playNotificationSound, showBrowserNotification } from '@/utils/notifications';
import type { Message } from '@/types/api';
import { apiGetRequests, safetyKeys } from './api/sos.api';
import { setActiveSos } from './store/active-sos';
import { isAlert, parseSosBody, type SosUpdateEvent } from './utils/sos-core';

/** Everything the socket does for SOS. It loads on the first SOS event or message, not with the app. */

const queryClient = () => (window as any).queryClient as import('@tanstack/react-query').QueryClient | undefined;

/** An alert or a contact request changed: the cached message is updated, and my own running SOS follows. */
export function onSosUpdate(e: SosUpdateEvent): void {
	const st = e?.sos_state;
	if (!st) return;
	const qc = queryClient();
	if (qc && e.channel_id && e.message_id) {
		qc.setQueryData(['messages', e.channel_id], (old: any) => mapPollMessage(old, e.message_id, (m: Message) => ({ ...m, sos_state: st })));
	}
	if (isAlert(st) && st.user_id === useAuthStore.getState().user?.id) setActiveSos(st);
	if (st.kind === 'contact_request') void qc?.invalidateQueries({ queryKey: safetyKeys.requests });
}

/** An emergency contact link changed (a request, an answer, a removal): both lists are read again. */
export function onSafetyContact(): void {
	const qc = queryClient();
	void qc?.invalidateQueries({ queryKey: safetyKeys.contacts });
	void qc?.invalidateQueries({ queryKey: safetyKeys.requests });
}

/** Whether an SOS from `senderId` rings through a muted chat: only for people whose emergency contact I agreed to be. */
async function isAcceptedContactOf(senderId: string): Promise<boolean> {
	const qc = queryClient();
	try {
		const list = qc ? await qc.fetchQuery({ queryKey: safetyKeys.requests, queryFn: apiGetRequests, staleTime: 60_000 }) : await apiGetRequests();
		return list.some((r) => r.user_id === senderId && r.status === 'accepted');
	} catch {
		return false;
	}
}

/**
 * A new `sos` message from someone else arrived and I am not looking at that chat. An alert from a person whose
 * emergency contact I am sounds and pops up even when the chat is muted; every other `sos` message (a contact request,
 * or an alert from a help channel) follows the chat's mute like any message. `showPopup` says the window is not in
 * front, as for ordinary messages.
 */
export async function onIncomingSos(msg: Message, showPopup: boolean, viewing = false): Promise<void> {
	await sosStringsReady();
	const channels = useChannelStore.getState().channels;
	const channel = channels.find((c) => c.id === msg.channel_id);
	const me = useAuthStore.getState().user?.id;
	if (!channel || !me) return;
	const name = channel.member_names?.[msg.sender_id] || i18n.t('chat.someone');
	const alert = isAlert(msg.sos_state);
	const urgent = alert && (await isAcceptedContactOf(msg.sender_id));
	// In the chat I am looking at, only an urgent alert adds a sound and a toast (the card itself is already on screen).
	if (viewing && !urgent) return;
	if (!urgent && !shouldNotifyForChannel(channel, false)) return;

	if (urgent) {
		playNotificationSound('message');
		toast.error(i18n.t('sos.notify.title', { name }), { description: i18n.t('sos.notify.body'), duration: 15_000 });
	} else {
		playNotificationSound('message');
	}
	if (viewing) return;
	if (!showPopup && !urgent) return;
	const body = alert ? (parseSosBody(await decryptMessage(msg))?.note ?? i18n.t('sos.notify.body')) : i18n.t('sos.notify.request');
	showBrowserNotification(alert ? i18n.t('sos.notify.title', { name }) : i18n.t('sos.notify.request_title', { name }), urgent ? i18n.t('sos.notify.body') : body, {
		kind: 'message',
		channelId: msg.channel_id,
		tag: urgent ? `sos-${msg.channel_id}` : undefined,
		subtitle: `#${getChannelDisplayName(channel, me)}`,
		sender: senderFrom(msg.sender_id, name, channel.member_avatars?.[msg.sender_id]),
		requireInteraction: urgent,
	} as Parameters<typeof showBrowserNotification>[2]);
}
