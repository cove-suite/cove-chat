import { visibleSource } from '@/lib/markdown';

/** An invite link inside a typed message: its code, and the text to show next to the invite card. */
export interface InviteInText {
	code: string;
	/**
	 * The message without the link when the link opens or closes it ('' when the message is only the link).
	 * A link in the middle of a sentence is left in place: removing it would break the sentence.
	 */
	text: string;
}

const INVITE_CODE = /\/join\/([a-zA-Z0-9-]+)/;
/** Punctuation that may be left hanging on a pasted link. */
const STRAY = '[\\\\.,;:!?]*';

/**
 * Finds the first invite link of a message. Only what is shown changes: copy, edit and reply keep the original.
 *
 * @param text - Decrypted message text.
 * @returns the invite, or null when the message holds no `/join/<code>`.
 */
export function findInvite(text: string | undefined): InviteInText | null {
	const code = text?.match(INVITE_CODE)?.[1];
	// An invite in hidden text gets no card.
	if (!text || !code || !visibleSource(text).includes(`/join/${code}`)) return null;
	// A whole link (with a scheme, a host, or a bare /join/ path) standing on its own between spaces.
	const link = `(?:(?:https?://|www\\.)[^\\s<>()]*?|[\\w-]+(?:\\.[\\w-]+)+(?::\\d+)?)?/join/${code}/?(?:[?#]\\S*?)?${STRAY}`;
	const shown = text.replace(new RegExp(`^\\s*${link}(?=\\s|$)`), '').replace(new RegExp(`(^|\\s)${link}\\s*$`), '').trim();
	if (shown === text.trim()) return { code, text };
	// Only list or quote marks left over count as nothing.
	return { code, text: /^[\s>*_~|`#\\.,-]*$/.test(shown) ? '' : shown };
}

/** Whether `url` is the invite link of `code` (its generic link preview would only repeat the card). */
export function isInviteUrl(url: string | null, code: string): boolean {
	return !!url && new RegExp(`/join/${code}(?![a-zA-Z0-9-])`).test(url);
}
