/** What the desktop or Android app asked for when it opened /app-sign-in. */
export interface AppSignInRequest {
	/** base64url SHA-256 of the app's verifier. */
	challenge: string;
	state: string;
	/** The desktop listener's port, or the Android app. */
	to: number | 'android';
}

const BASE64URL_SHA256 = /^[A-Za-z0-9_-]{43}$/;
const STATE = /^[A-Za-z0-9_-]{16,128}$/;

/** Reads the address bar. Null for anything that is not exactly what the apps send. */
export function parseAppSignIn(search: string): AppSignInRequest | null {
	const params = new URLSearchParams(search);
	const one = (name: string) => (params.getAll(name).length === 1 ? params.get(name)! : '');
	const challenge = one('challenge');
	const state = one('state');
	const to = one('to');
	if (!BASE64URL_SHA256.test(challenge) || !STATE.test(state)) return null;
	if (to === 'android') return { challenge, state, to };
	const port = /^[1-9][0-9]{3,4}$/.test(to) ? Number(to) : 0;
	return port >= 1024 && port <= 65535 ? { challenge, state, to: port } : null;
}

/**
 * The only two places a sign-in code is ever sent. Any Android app can register for cove:// addresses; the intent form
 * names ours, so no other app is offered the code.
 */
export function appSignInTarget(request: AppSignInRequest, code: string): string {
	const query = new URLSearchParams({ code, state: request.state }).toString();
	return request.to === 'android' ? `intent://sign-in?${query}#Intent;scheme=cove;package=com.cove.chat;end` : `http://127.0.0.1:${request.to}/done?${query}`;
}
