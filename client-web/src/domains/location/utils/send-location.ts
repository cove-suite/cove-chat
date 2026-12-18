import { toast } from 'sonner';

import i18n from '@/i18n';
import { useAppStore } from '@/store/store';
import { wsSendMessage } from '@/ws';
import { cancelExpectedShare, expectLiveShare } from '../store/live-shares';
import { buildLocationBody, locationErrorKey, type LocationDraft } from './location';

/**
 * Sends a location message into a chat, and when it is live announces the share so positions follow once the server
 * confirms the message. Shows a plain toast and returns false when it could not be sent.
 */
export async function sendLocationMessage(channelId: string, draft: LocationDraft, replyToId?: string): Promise<boolean> {
	if (useAppStore.getState().wsState !== 'connected') {
		toast.error(i18n.t(locationErrorKey(undefined)));
		return false;
	}
	const body = buildLocationBody(draft);
	if (!body) {
		toast.error(i18n.t(locationErrorKey('location_invalid')));
		return false;
	}
	if (draft.liveMs) expectLiveShare(channelId, Date.now() + draft.liveMs);
	const ok = await wsSendMessage(channelId, body, 'location', 'none', replyToId);
	if (!ok) {
		cancelExpectedShare(channelId);
		toast.error(i18n.t(locationErrorKey(undefined)));
		return false;
	}
	return true;
}
