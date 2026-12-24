import { toast } from 'sonner';

import i18n from '@/i18n';
import { signInStringsReady } from '../strings/register';
import { ssoErrorKey } from './sso';

/** For someone already signed in, whose "Connect" did not work. */
export async function toastSsoError(code: string) {
	await signInStringsReady();
	toast.error(i18n.t(ssoErrorKey(code)), { id: 'sso-error' });
}
