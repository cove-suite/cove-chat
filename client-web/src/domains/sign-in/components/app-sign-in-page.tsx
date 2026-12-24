import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconKey } from '@cove-suite/icons';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@cove-suite/ui';

import { BASE_URL } from '@/api/client';
import { CLIENT_HEADER, clientHeaderValue } from '@/lib/api-standard';
import { useAppStore } from '@/store/store';
import { getThemeEngine } from '@/domains/themes/utils/theme-engine';
import { definitionFor } from '@/domains/themes/utils/theme-settings';
import { appSignInTarget, parseAppSignIn, type AppSignInRequest } from '../utils/app-sign-in';
import { getPasskey, isPromptClosed, type RequestOptionsJSON } from '../utils/webauthn';

/** Not the shared API client: no cookie may be sent or set here, and nothing may sign this browser out. */
async function post<T>(path: string, body: unknown): Promise<T> {
	const res = await fetch(`${BASE_URL}${path}`, {
		method: 'POST',
		credentials: 'omit',
		headers: { 'Content-Type': 'application/json', [CLIENT_HEADER]: clientHeaderValue('web', __APP_VERSION__) },
		body: JSON.stringify(body),
	});
	const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
	if (!res.ok || !data) throw new Error(data?.error ?? 'auth.errors.passkey_failed');
	return data;
}

async function getCode(request: AppSignInRequest): Promise<string> {
	const { options, state } = await post<{ options: RequestOptionsJSON; state: string }>('/api/login/passkey/start', {});
	const credential = await getPasskey(options);
	const { code } = await post<{ code?: string }>('/api/login/passkey/finish', { state, credential, app: { challenge: request.challenge } });
	if (!code) throw new Error('auth.errors.passkey_failed');
	return code;
}

/** /app-sign-in: the desktop and Android apps send the person's browser here to use a passkey. */
export default function AppSignInPage({ go = (url: string) => window.location.assign(url) }: { go?: (url: string) => void }) {
	const { t } = useTranslation();
	const request = useMemo(() => parseAppSignIn(window.location.search), []);
	const [target, setTarget] = useState('');
	const [error, setError] = useState('');
	const [busy, setBusy] = useState(false);
	const { themeId, customTheme, mode } = useAppStore.getState();
	const supported = typeof window.PublicKeyCredential !== 'undefined';

	useEffect(() => {
		getThemeEngine().apply(definitionFor(themeId, customTheme), mode);
	}, [themeId, customTheme, mode]);

	const signIn = async () => {
		if (!request || busy) return;
		setBusy(true);
		setError('');
		try {
			const url = appSignInTarget(request, await getCode(request));
			setTarget(url);
			go(url);
		} catch (err) {
			if (!isPromptClosed(err)) setError(t((err as Error).message, { defaultValue: t('auth.errors.passkey_failed') }));
		} finally {
			setBusy(false);
		}
	};

	return (
		<main className="flex h-screen w-full flex-col items-center justify-center bg-background p-4">
			<Card className="w-full max-w-[480px] border-border bg-secondary/50 text-foreground sm:p-4">
				<CardHeader className="space-y-2 pb-6 text-center">
					<CardTitle className="text-2xl font-bold tracking-wide text-foreground">{t('signin.app_page_title')}</CardTitle>
					{request && !target && <CardDescription className="text-base text-muted-foreground">{t('signin.app_page_description')}</CardDescription>}
				</CardHeader>
				<CardContent className="space-y-4 text-center">
					{!request ? (
						<p role="alert" className="text-sm text-destructive">
							{t('signin.app_bad_link')}
						</p>
					) : target ? (
						<>
							<p role="status" className="text-sm text-foreground">
								{t('signin.app_done')}
							</p>
							{/* A phone browser may hold back an app link until it is tapped. */}
							{request.to === 'android' && (
								<a href={target} className="text-sm font-medium text-link hover:underline">
									{t('signin.app_open')}
								</a>
							)}
						</>
					) : supported ? (
						<Button type="button" className="h-11 w-full text-base" autoFocus disabled={busy} onClick={() => void signIn()}>
							<IconKey />
							{t('signin.passkey_sign_in')}
						</Button>
					) : (
						<p className="text-sm text-muted-foreground">{t('signin.passkey_unsupported')}</p>
					)}
					{error && (
						<p role="alert" className="text-sm text-destructive">
							{error}
						</p>
					)}
				</CardContent>
			</Card>
		</main>
	);
}
