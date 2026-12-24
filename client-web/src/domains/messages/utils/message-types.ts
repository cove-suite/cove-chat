/** Message types this build knows how to render. Anything else is shown as a placeholder (docs/api-standard.md section 5). */
export const KNOWN_MESSAGE_TYPES = ['text', 'file', 'voice', 'video', 'invite', 'sticker', 'bot', 'poll', 'location', 'contact', 'sos', 'reminder'] as const;

/**
 * Whether a message type from the server is one this client can render. A newer server may introduce types an
 * older client has never seen; those must degrade to a placeholder card, not crash or vanish.
 *
 * @param type - The `type` field of a message.
 */
export function isKnownMessageType(type: string): boolean {
	return (KNOWN_MESSAGE_TYPES as readonly string[]).includes(type);
}

/** Types whose decrypted body is read as text: the message text itself, or the JSON of an invite, sticker or bot message. */
const TEXT_BODY_TYPES = new Set(['text', 'invite', 'sticker', 'bot', 'poll', 'location', 'contact', 'sos', 'reminder']);

/**
 * Whether the message list decrypts this message up front (its body is text). File, voice and video messages
 * decrypt their bytes lazily instead.
 *
 * @param type - The `type` field of a message.
 */
export function hasTextBody(type: string): boolean {
	return TEXT_BODY_TYPES.has(type);
}

/**
 * Whether a message's body is decrypted as it is loaded: text bodies, and the description of a file (name, size,
 * caption), so that the files of one message are laid out and named without waiting.
 */
export const needsBody = (type: string): boolean => type === 'file' || hasTextBody(type);
