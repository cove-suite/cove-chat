import { toast } from 'sonner';

import i18n from '@/i18n';
import { mapPollMessage } from '@/domains/polls/utils/polls';
import type { Message } from '@/types/api';
import { bindPendingShare, cancelExpectedShare } from './store/live-shares';
import { applyLiveEvent, type LocationLiveEvent } from './utils/location-core';

/** Everything the socket does for locations. It loads on the first location event, not with the app. */

/** My own location message came back from the server: a live one starts sending positions. */
export function onOwnLocation(msg: Pick<Message, 'channel_id' | 'id'>): void {
	bindPendingShare(msg.channel_id, msg.id);
}

/** The server refused a location. */
export function onLocationRefused(code: string, channelId?: string): void {
	if (channelId) cancelExpectedShare(channelId);
	if (code === 'location_invalid') toast.error(i18n.t('location.errors.invalid'));
}

/** Someone's live location moved or ended: every loaded chat is updated, not just the open one. */
export function onLocationLive(e: LocationLiveEvent): void {
	const queryClient = (window as any).queryClient;
	if (!queryClient || !e?.channel_id || !e.message_id) return;
	queryClient.setQueryData(['messages', e.channel_id], (old: any) =>
		mapPollMessage(old, e.message_id, (m: Message) => ({ ...m, live_state: applyLiveEvent(m.live_state, e) })),
	);
}
