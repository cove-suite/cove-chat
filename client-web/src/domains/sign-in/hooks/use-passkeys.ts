import { useServerCapabilities } from '@/domains/system/api/use-server-capabilities';
import { isWails } from '@/utils/wails';

/**
 * Whether this client can start a passkey sign-in: in the desktop app through the person's browser, on the web with
 * the browser's own passkey support. Also the server's `app_sign_in_url`.
 */
export function usePasskeys() {
	const { supports, appSignInUrl } = useServerCapabilities();
	const supported = supports('passkeys');
	const here = isWails() ? Boolean(appSignInUrl) : typeof window.PublicKeyCredential !== 'undefined';
	return { supported, available: supported && here, appSignInUrl };
}
