/** The query of the connect page (docs/bots-api.md section 13). The server has the last word; this stops the rest. */

const KEYS = ['name', 'username', 'description', 'redirect_uri', 'webhook_url', 'scopes', 'state', 'code_challenge', 'code_challenge_method'] as const;
const REQUIRED = ['name', 'username', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method'] as const;

type Key = (typeof KEYS)[number];
export type ConnectRequest = Partial<Record<Key, string>> & Record<(typeof REQUIRED)[number], string>;

/** Longer than any request that follows the rules. */
const MAX_QUERY = 8192;
/** Characters that show as nothing or reorder text, which could disguise what is shown (backend bots/connect.go). */
// U+16FE4 is a combining mark, listed on purpose: alone it shows as nothing.
// eslint-disable-next-line no-misleading-character-class
const BLANK = /[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{Co}\p{Zl}\p{Zp}\u2800\ufffc\u{16fe4}\u{1d159}]/u;
const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;
const SELECTORS = ['\ufe0e', '\ufe0f'];

/**
 * Whether `text` hides nothing and shows something. The joiners stay between two drawn characters (Persian and emoji
 * need them) and the emoji selectors after one.
 */
export function isPlainText(text: string, lines = false): boolean {
	const chars = [...text];
	const drawn = (i: number) => i >= 0 && i < chars.length && !BLANK.test(chars[i]) && !/\s/.test(chars[i]);
	const fine = chars.every((c, i) => {
		if (lines && (c === '\n' || c === '\r')) return true;
		if (c === '\u200c' || c === '\u200d') return drawn(SELECTORS.includes(chars[i - 1]) ? i - 2 : i - 1) && drawn(i + 1);
		if (SELECTORS.includes(c)) return drawn(i - 1);
		return !BLANK.test(c);
	});
	return fine && (text === '' || chars.some((c) => !BLANK.test(c) && VISIBLE.test(c)));
}
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

function isRedirect(value: string): boolean {
	if (value.length > 2048 || !/^https?:\/\/[!-~]+$/.test(value) || /[?#\\]/.test(value)) return false;
	try {
		const url = new URL(value);
		return !url.username && !url.password && (url.protocol === 'https:' || LOOPBACK.includes(url.hostname));
	} catch {
		return false;
	}
}

/** The request in `search`, or null when anything is unknown, repeated, missing or cannot be right. */
export function parseConnectQuery(search: string): ConnectRequest | null {
	if (search.length > MAX_QUERY) return null;
	const out: Partial<Record<Key, string>> = {};
	for (const [key, value] of new URLSearchParams(search)) {
		if (!(KEYS as readonly string[]).includes(key) || Object.hasOwn(out, key)) return null;
		out[key as Key] = value;
	}
	if (REQUIRED.some((key) => !out[key]?.trim())) return null;
	const request = out as ConnectRequest;
	const name = request.name.trim();
	if ([...name].length > 64 || !isPlainText(name) || !isPlainText((request.description ?? '').trim(), true) || !isRedirect(request.redirect_uri)) return null;
	return request;
}

/** Where Cancel goes. Only for a request the server has accepted. */
export function cancelTarget(request: ConnectRequest): string {
	const url = new URL(request.redirect_uri);
	url.search = new URLSearchParams({ error: 'access_denied', state: request.state }).toString();
	return url.href;
}

/** Whether the address the server answered with is the app's own redirect address with a code and its state. */
export function isExpectedRedirect(target: string, request: ConnectRequest): boolean {
	try {
		const to = new URL(target);
		const from = new URL(request.redirect_uri);
		const params = [...to.searchParams.keys()].sort().join();
		return (
			to.origin === from.origin &&
			to.pathname === from.pathname &&
			!to.username &&
			!to.password &&
			!to.hash &&
			params === 'code,state' &&
			!!to.searchParams.get('code') &&
			to.searchParams.get('state') === request.state
		);
	} catch {
		return false;
	}
}
