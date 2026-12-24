import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconKey } from '@cove-suite/icons';
import { Button } from '@cove-suite/ui';

import { usePasskeySignIn } from '../hooks/use-passkey-sign-in';
import { BrowserWaiting } from './browser-waiting';

/** "or / Sign in with a passkey" under the password form; `bare` leaves out the "or" (under the provider buttons). */
export default function PasskeyLogin({ bare }: { bare?: boolean }) {
	const { t } = useTranslation();
	const [error, setError] = useState('');
	const passkey = usePasskeySignIn({ onError: setError });

	return (
		<div className={bare ? 'space-y-3' : 'mt-4 space-y-4'}>
			{!bare && (
				<div className="flex items-center gap-3 text-sm text-muted-foreground">
					<span className="h-px flex-1 bg-border" />
					{t('signin.or')}
					<span className="h-px flex-1 bg-border" />
				</div>
			)}
			{passkey.waiting ? (
				<BrowserWaiting onCancel={passkey.cancel} />
			) : (
				<Button type="button" variant="outline" className="h-11 w-full text-base" disabled={passkey.busy} onClick={() => void passkey.run()}>
					<IconKey />
					{t('signin.passkey_sign_in')}
				</Button>
			)}
			{error && (
				<p role="alert" className="text-center text-sm text-destructive">
					{error}
				</p>
			)}
		</div>
	);
}
