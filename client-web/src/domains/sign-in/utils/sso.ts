import { BASE_URL } from '@/api/client';
import { isWails } from '@/utils/wails';
import { AppSignIn } from '@/wailsjs/go/main/App';
import { useAuthStore } from '@/store/store';
import { apiAppSignIn } from '../api/sign-in.api';

/** The only errors a provider sign-in can come back with. Nothing else from the address is ever shown. */
const ERRORS = [
	'sso_no_account',
	'sso_failed',
	'sso_expired',
	'sso_cancelled',
	'sso_unavailable',
	'sso_refused',
	'sso_already_linked',
	'sso_other_account',
	'privacy_notice_required',
	'demo_full',
	'demo_signup_limit',
].map((name) => `auth.errors.${name}`);

export const ssoErrorKey = (code: string): string => (ERRORS.includes(code) ? code : 'auth.errors.sso_failed');

/** An address the server answered with, which may be relative to it. */
export const serverAddress = (url: string): string => new URL(url, BASE_URL || window.location.origin).href;

export const goTo = (url: string) => window.location.assign(url);

/** `noticeVersion` is the privacy notice a new account accepts; `confirm` asks a signed-in person to prove who they are. */
export function ssoStartUrl(id: string, to: 'web' | 'app', noticeVersion?: string, confirm = false): string {
	const query = new URLSearchParams({ to });
	if (noticeVersion) query.set('privacy_notice_version', noticeVersion);
	if (confirm) query.set('confirm', '1');
	return `${BASE_URL}/api/sso/${encodeURIComponent(id)}/start?${query}`;
}

/**
 * Signs in at the provider. The web page leaves for it; the desktop app waits for the person's browser and resolves
 * once it has its new session. Someone already signed in is only confirming who they are, so the answer must be for the
 * same account: the provider may belong to another one, and what they confirm must not happen there.
 */
export async function signInWithSso(id: string, doneLine: string, noticeVersion?: string): Promise<void> {
	const current = useAuthStore.getState().user?.id;
	if (!isWails()) {
		goTo(ssoStartUrl(id, 'web', noticeVersion, Boolean(current)));
		return;
	}
	const { code, verifier } = await AppSignIn(serverAddress(ssoStartUrl(id, 'app', noticeVersion, Boolean(current))), doneLine);
	const user = await apiAppSignIn(code, verifier);
	if (current && user.id !== current) throw new Error('auth.errors.sso_other_account');
	useAuthStore.getState().completeSignIn(user);
}
