import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { IconCheck, IconKey } from '@cove-suite/icons';
import { Button } from '@cove-suite/ui';

import { isWails } from '@/utils/wails';
import { apiConfirmFinish, apiConfirmStart, apiGetSecurity, securityKey } from '../api/sign-in.api';
import { useSsoSignIn } from '../hooks/use-sso-sign-in';
import { useTwoFactorSupported } from '../hooks/use-two-factor-supported';
import { getPasskey, isPromptClosed } from '../utils/webauthn';
import { withName } from '../utils/with-name';
import { BrowserWaiting } from './browser-waiting';

interface Props {
	/** Tells the dialog there is no password to ask for. */
	onPasswordless: (passwordless: boolean) => void;
	/** The person just proved who they are. */
	onConfirmed: () => void;
}

/** Stands in for the password field of the confirmation dialog, for accounts made by single sign-on. */
export default function ConfirmWithoutPassword({ onPasswordless, onConfirmed }: Props) {
	const { t } = useTranslation();
	const supported = useTwoFactorSupported();
	const security = useQuery({ queryKey: securityKey, queryFn: apiGetSecurity, enabled: supported, refetchOnMount: 'always' });
	const passwordless = security.data?.has_password === false;
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const [confirmed, setConfirmed] = useState(false);
	const done = () => {
		setConfirmed(true);
		onConfirmed();
	};
	const sso = useSsoSignIn({ onError: setError, onSignedIn: done });

	useEffect(() => {
		onPasswordless(passwordless);
	}, [passwordless, onPasswordless]);

	if (!passwordless) return null;

	// The desktop app has no passkeys of its own here.
	const passkey = !isWails() && typeof window.PublicKeyCredential !== 'undefined' && Boolean(security.data?.passkeys?.length);
	const providers = security.data?.sso?.filter((p) => p.connected) ?? [];

	const confirmWithPasskey = async () => {
		setBusy(true);
		setError('');
		try {
			const { options, state } = await apiConfirmStart();
			await apiConfirmFinish(state, await getPasskey(options));
			done();
		} catch (err) {
			if (!isPromptClosed(err)) setError(t((err as Error).message, { defaultValue: t('auth.errors.passkey_failed') }));
		} finally {
			setBusy(false);
		}
	};

	if (confirmed || security.data?.confirmed) {
		return (
			<p role="status" className="flex items-center gap-2 text-sm text-foreground">
				<IconCheck size={16} className="shrink-0" />
				{t('signin.confirmed')}
			</p>
		);
	}

	return (
		<div className="space-y-2">
			<p className="text-sm text-muted-foreground">{t(passkey || providers.length ? 'signin.confirm_identity' : 'signin.confirm_elsewhere')}</p>
			{sso.waiting ? (
				<BrowserWaiting onCancel={sso.cancel} />
			) : (
				<>
					{passkey && (
						<Button type="button" variant="outline" className="w-full" disabled={busy || sso.busy} onClick={() => void confirmWithPasskey()}>
							<IconKey />
							{t('signin.use_passkey')}
						</Button>
					)}
					{providers.map((p) => (
						<Button key={p.id} type="button" variant="outline" className="w-full min-w-0" disabled={busy || sso.busy} onClick={() => void sso.run(p.id)}>
							<span className="truncate">{withName((name) => t('signin.sso_continue', { name }), p.name)}</span>
						</Button>
					))}
				</>
			)}
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{error}
				</p>
			)}
		</div>
	);
}
