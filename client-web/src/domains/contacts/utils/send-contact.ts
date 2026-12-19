import { toast } from 'sonner';

import i18n from '@/i18n';
import { useAppStore } from '@/store/store';
import { wsSendMessage } from '@/ws';
import { buildContactBody, type CardTarget, type ContactDetails, type FieldChoice } from './contact';

/**
 * Sends a contact card into a chat. A card of the sender's own account carries phone and email only as ticked in
 * `chosen` (and only the saved ones); anyone else's card carries neither. Shows a plain toast and returns false when
 * it could not be sent.
 */
export async function sendContactMessage(
	channelId: string,
	target: CardTarget,
	opts: { own: boolean; details?: ContactDetails; chosen?: FieldChoice; replyToId?: string },
): Promise<boolean> {
	if (useAppStore.getState().wsState !== 'connected') {
		toast.error(i18n.t('contacts.errors.failed'));
		return false;
	}
	const body = buildContactBody(target, opts.own, opts.details, opts.chosen);
	const ok = await wsSendMessage(channelId, body, 'contact', 'none', opts.replyToId);
	if (!ok) toast.error(i18n.t('contacts.errors.failed'));
	return ok;
}
