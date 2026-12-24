import { toast } from 'sonner';

import i18n from '@/i18n';
import { signInStringsReady } from '../strings/register';
import { ssoErrorKey } from './sso';

/** After confirming at a provider, which left the page the person was on. */
export async function toastConfirmed() {
	await signInStringsReady();
	toast.success(i18n.t('signin.confirmed'));
}

/** For someone already signed in, whose "Connect" did not work. */
export async function toastSsoError(code: string) {
	await signInStringsReady();
	toast.error(i18n.t(ssoErrorKey(code)), { id: 'sso-error' });
}
