import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useAuthStore } from '@/store/store';
import { isWails } from '@/utils/wails';
import { AppSignIn, CancelAppSignIn } from '@/wailsjs/go/main/App';
import { apiAppSignIn, apiPasskeyFinish, apiPasskeyStart } from '../api/sign-in.api';
import { getPasskey, isPromptClosed } from '../utils/webauthn';
import { usePasskeys } from './use-passkeys';

interface Options {
	/** Set when the passkey is the second step after a password. Not used by the desktop app. */
	challenge?: string;
	onError: (message: string) => void;
	onExpired?: () => void;
}

/** Signs in with a passkey: here on the web, or in the person's browser for the desktop app. */
export function usePasskeySignIn({ challenge, onError, onExpired }: Options) {
	const { t } = useTranslation();
	const completeSignIn = useAuthStore((s) => s.completeSignIn);
	const { appSignInUrl } = usePasskeys();
	const [busy, setBusy] = useState(false);
	const running = useRef(false);

	// Leaving the screen stops the desktop app waiting for the browser.
	useEffect(
		() => () => {
			if (running.current && isWails()) void CancelAppSignIn();
		},
		[],
	);

	const run = async () => {
		if (running.current) return;
		running.current = true;
		setBusy(true);
		onError('');
		try {
			if (isWails()) {
				const { code, verifier } = await AppSignIn(appSignInUrl ?? '', t('signin.app_done'));
				completeSignIn(await apiAppSignIn(code, verifier));
			} else {
				const { options, state } = await apiPasskeyStart(challenge);
				const credential = await getPasskey(options);
				completeSignIn(await apiPasskeyFinish(state, credential));
			}
		} catch (err) {
			// The desktop shell rejects with a plain string.
			if (err === 'cancelled' || isPromptClosed(err)) return;
			if (typeof err === 'string') {
				onError(t('auth.errors.app_sign_in_failed'));
				return;
			}
			const key = (err as Error).message;
			if (key === 'auth.errors.challenge_expired' && onExpired) onExpired();
			else onError(t(key, { defaultValue: t('auth.errors.passkey_failed') }));
		} finally {
			running.current = false;
			setBusy(false);
		}
	};

	return { run, busy, waiting: busy && isWails(), cancel: () => void CancelAppSignIn() };
}
