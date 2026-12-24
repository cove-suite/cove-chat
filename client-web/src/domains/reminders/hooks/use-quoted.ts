import { useEffect } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';

import { APIError } from '@/api/client';
import { albums } from '@/domains/albums/lazy';
import { needsBody } from '@/domains/messages/utils/message-types';
import { pinSnippet } from '@/domains/pins/utils/pins';
import { useAuthStore, useChannelStore, useCryptoStore } from '@/store/store';
import type { Channel, Message } from '@/types/api';
import { decryptText, onWS } from '@/ws';
import { apiGetMessage } from '../api/reminders';
import type { ReminderTarget } from '../utils/reminder';

type Quoted = Message & { text?: string };

const readQuoted = async (msg: Message): Promise<Quoted> => ({
	...msg,
	text: needsBody(msg.type) ? await decryptText(msg.channel_id, msg.ciphertext, msg.nonce) : undefined,
});

/** The copy the app already holds, when the chat's history was read. */
function localCopy(client: QueryClient, channelId: string, messageId: string): Quoted | undefined {
	const data = client.getQueryData<{ pages?: Quoted[][] }>(['messages', channelId]);
	for (const page of data?.pages ?? []) {
		const found = page.find((m) => m.id === messageId);
		if (found) return found;
	}
	return undefined;
}

/** Null: the message is not there for this account any more. A network failure throws, and is tried again. */
async function loadQuoted({ channel_id, message_id }: ReminderTarget): Promise<Quoted | null> {
	try {
		return await readQuoted(await apiGetMessage(channel_id, message_id));
	} catch (err) {
		if (err instanceof APIError && (err.status === 403 || err.status === 404)) return null;
		throw err;
	}
}

/** How long until a failed load is tried again. */
export const QUOTE_RETRY_MS = 30_000;

export type QuotedState =
	| { state: 'loading' }
	| { state: 'gone' }
	/** Not loaded for now (offline): the card goes without the quote. */
	| { state: 'failed'; channel: Channel }
	| { state: 'ready'; channel: Channel; message: Quoted; sender: string; text: string };

/** The message a reminder is about, followed while it is shown. */
export function useQuoted(target: ReminderTarget | null): QuotedState {
	const { t } = useTranslation();
	const client = useQueryClient();
	const channelId = target?.channel_id ?? '';
	const messageId = target?.message_id ?? '';
	const channel = useChannelStore((s) => s.channels.find((c) => c.id === channelId));
	const listLoaded = useChannelStore((s) => s.channels.length > 0);
	const hasKey = useCryptoStore((s) => s.channelKeys.has(channelId));
	const me = useAuthStore((s) => s.user);
	const query = useQuery({
		queryKey: ['reminder-quote', messageId, channelId],
		queryFn: () => loadQuoted({ channel_id: channelId, message_id: messageId }),
		enabled: !!target && !!channel && hasKey,
		staleTime: 30_000,
		retry: false,
		refetchInterval: (q) => (q.state.data === undefined && q.state.errorUpdateCount > 0 ? QUOTE_RETRY_MS : false),
	});
	const { refetch } = query;

	useEffect(() => {
		if (!messageId) return;
		const queryKey = ['reminder-quote', messageId];
		const offDelete = onWS('message_delete', (payload: unknown) => {
			if ((payload as { message_id?: string } | null)?.message_id === messageId) client.setQueriesData({ queryKey }, null);
		});
		const offUpdate = onWS('message_update', (payload: unknown) => {
			if ((payload as { id?: string } | null)?.id === messageId) void refetch();
		});
		const offOpen = onWS('open', () => void (useCryptoStore.getState().channelKeys.has(channelId) && refetch()));
		return () => {
			offDelete();
			offUpdate();
			offOpen();
		};
	}, [client, channelId, messageId, refetch]);

	if (!target || (listLoaded && !channel) || query.data === null) return { state: 'gone' };
	// Shown at once from the app's own copy; the server's answer then confirms it, or says it is gone.
	const message = query.data ?? localCopy(client, channelId, messageId);
	if (!message || !channel) return channel && query.errorUpdateCount > 0 ? { state: 'failed', channel } : { state: 'loading' };

	const sender =
		channel.member_names?.[message.sender_id] || (message.sender_id === me?.id ? me.username : '') || t('chat.unknown_user');
	return { state: 'ready', channel, message, sender, text: quotedText(message, t) };
}

function quotedText(msg: Quoted, t: TFunction): string {
	if (msg.text === '[encrypted]' || msg.text === '[decryption failed]') return t('scheduled.undecryptable');
	if (msg.type === 'file') return albums()?.partsLabel([msg]) ?? t('chat.pins.kind.file');
	const snippet = pinSnippet(msg);
	if (snippet) return snippet;
	if (msg.type === 'location' || msg.type === 'contact') return t(msg.type === 'location' ? 'location.label' : 'contacts.label');
	if (msg.type === 'sos') return t('sos.label');
	return t(`chat.pins.kind.${msg.type}`, { defaultValue: t('chat.pins.kind.other') });
}
