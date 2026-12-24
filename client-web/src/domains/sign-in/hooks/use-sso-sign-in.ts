import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { isWails } from '@/utils/wails';
import { CancelAppSignIn } from '@/wailsjs/go/main/App';
import { signInWithSso } from '../utils/sso';

/** `run` starts a provider sign-in; `waiting` is true while the desktop app waits for the browser. */
export function useSsoSignIn({ onError, onSignedIn, noticeVersion }: { onError: (message: string) => void; onSignedIn?: () => void; noticeVersion?: string }) {
	const { t } = useTranslation();
	const [busy, setBusy] = useState(false);
	const running = useRef(false);

	// Leaving the screen stops the desktop app waiting for the browser.
	useEffect(
		() => () => {
			if (running.current && isWails()) void CancelAppSignIn();
		},
		[],
	);

	const run = async (id: string) => {
		if (running.current) return;
		running.current = true;
		setBusy(true);
		onError('');
		try {
			await signInWithSso(id, t('signin.app_done'), noticeVersion);
			if (isWails()) onSignedIn?.();
		} catch (err) {
			// The desktop shell rejects with a plain string.
			if (err === 'cancelled') return;
			const key = typeof err === 'string' ? 'auth.errors.app_sign_in_failed' : (err as Error).message;
			onError(t(key, { defaultValue: t('auth.errors.app_sign_in_failed') }));
		} finally {
			running.current = false;
			setBusy(false);
		}
	};

	return { run, busy, waiting: busy && isWails(), cancel: () => void CancelAppSignIn() };
}
