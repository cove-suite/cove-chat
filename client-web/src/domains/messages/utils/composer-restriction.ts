import type { Channel } from '@/types/api';
import { isSystemChannel } from '@/utils/channel';

/** Why the user cannot write in a chat: the key under `composerNotice` in the locale files. */
export type ComposerRestriction = 'system' | 'deleted' | 'blocked' | 'blockedBot' | 'readOnly' | 'adminsOnly' | 'noPermission';

/**
 * Whether the composer must give way to an action or a one-line notice. The bar keeps its place and height, so the layout does not jump.
 *
 * @param channel The open chat.
 * @param peerBlocked The current user blocked the other person or bot of this direct chat.
 * @param peerId The other member of a direct chat; undefined in a group.
 */
export function composerRestriction(channel: Channel, peerBlocked: boolean, peerId?: string): ComposerRestriction | null {
	if (isSystemChannel(channel)) return 'system';
	// An account that is gone comes first: unblocking it would lead nowhere.
	if (peerId && channel.member_statuses?.[peerId] === 'deleted') return 'deleted';
	if (peerBlocked) return peerId && channel.member_bots?.[peerId] ? 'blockedBot' : 'blocked';
	return null;
}

const ACTIONS = ['blocked', 'blockedBot', 'deleted'] as const;
export type ComposerActionReason = (typeof ACTIONS)[number];

/** Whether the chat offers one thing to do in place of writing. The other reasons only get a notice. */
export const hasComposerAction = (reason: ComposerRestriction): reason is ComposerActionReason =>
	(ACTIONS as readonly string[]).includes(reason);
