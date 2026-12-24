import type { Channel } from '@/types/api';
import { decryptText } from '@/ws';
import { isDirectMessage, getChannelDisplayName } from '@/utils/channel';
import i18n from '@/i18n';
import { pollPreview } from '@/domains/polls/utils/polls';
import { apiGetUser } from '@/api/client';
import { queryClient } from '@/lib/query-client';

const MAX_PREVIEW_LENGTH = 60;

function truncate(text: string): string {
	const singleLine = text.replace(/\s+/g, ' ').trim();
	return singleLine.length > MAX_PREVIEW_LENGTH
		? `${singleLine.slice(0, MAX_PREVIEW_LENGTH)}…`
		: singleLine;
}

/** The text of a `bot` message body (JSON); empty when it is not one. */
function botText(body: string): string {
	try {
		const parsed: unknown = JSON.parse(body);
		if (typeof parsed === 'object' && parsed !== null && 'text' in parsed && typeof parsed.text === 'string') return parsed.text;
	} catch {
		// Not JSON: nothing to show.
	}
	return '';
}

/** True when a `file` message body (JSON metadata) is a GIF from the picker. */
function isGifBody(body: string): boolean {
	try {
		const parsed: unknown = JSON.parse(body);
		return typeof parsed === 'object' && parsed !== null && 'gif' in parsed && parsed.gif === true;
	} catch {
		return false;
	}
}

/** Whether the account on a contact card is gone (deleted, or not found), read the same way the card bubble reads it. */
async function cardIsDeleted(text: string): Promise<boolean> {
	let userId: unknown;
	try {
		userId = (JSON.parse(text) as { user_id?: unknown }).user_id;
	} catch {
		return false;
	}
	if (typeof userId !== 'string' || !userId) return false;
	try {
		const u = await queryClient.fetchQuery({ queryKey: ['users', 'card', userId], queryFn: () => apiGetUser(userId as string), staleTime: 60_000, retry: false });
		return u.status === 'deleted';
	} catch {
		return true;
	}
}

function bodyForType(type: string, text: string, deletedCard = false): string {
	if (type === 'file' && isGifBody(text)) return i18n.t('gifs.badge');
	if (type === 'text') return truncate(text);
	if (type === 'bot') return truncate(botText(text)) || '[bot]';
	if (type === 'poll') return truncate(pollPreview(i18n.t('poll.label'), text));
	if (type === 'location') {
		const loc = (() => {
			try {
				return JSON.parse(text ?? '') as { name?: string; live?: unknown };
			} catch {
				return null;
			}
		})();
		if (loc?.live) return i18n.t('location.live_label');
		return truncate(loc?.name ? `${i18n.t('location.label')}: ${loc.name}` : i18n.t('location.label'));
	}
	if (type === 'contact') {
		const name = (() => {
			try {
				return (JSON.parse(text ?? '') as { username?: string }).username;
			} catch {
				return undefined;
			}
		})();
		const shown = deletedCard ? i18n.t('contacts.deleted') : name;
		return truncate(shown ? `${i18n.t('contacts.label')}: ${shown}` : i18n.t('contacts.label'));
	}
	if (type === 'sos') {
		const kind = (() => {
			try {
				return (JSON.parse(text ?? '') as { kind?: string }).kind;
			} catch {
				return undefined;
			}
		})();
		return truncate(kind === 'contact_request' ? i18n.t('sos.request_label') : i18n.t('sos.label'));
	}
	return `[${type}]`;
}

// Builds a Telegram-style "You: hey" / "Alice: [voice]" sidebar preview.
// Text is decrypted client-side — the backend only ever holds ciphertext.
export async function buildMessagePreview(
	channel: Channel,
	senderId: string,
	type: string,
	ciphertext: string,
	nonce: string,
	currentUserId: string,
): Promise<string> {
	if (type === 'reminder') return (await import('@/domains/reminders/load')).reminderPreview();
	const text = type === 'text' || type === 'bot' || type === 'poll' || type === 'location' || type === 'contact' || type === 'sos' || type === 'file' ? await decryptText(channel.id, ciphertext, nonce) : '';
	const body = bodyForType(type, text, type === 'contact' && (await cardIsDeleted(text)));

	const prefix =
		senderId === currentUserId
			? i18n.t('call.you')
			: channel.member_names?.[senderId] ||
			  (isDirectMessage(channel)
					? getChannelDisplayName(channel, currentUserId)
					: i18n.t('chat.someone'));
	return `${prefix}: ${body}`;
}
