import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@cove-suite/ui';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { MarkdownText } from '@/components/markdown-text';
import { useGetServerInfo } from '@/domains/auth/api/use-get-server-info';
import type { SsoProvider } from '../api/sign-in.api';
import { usePasskeys } from '../hooks/use-passkeys';
import { useSsoSignIn } from '../hooks/use-sso-sign-in';
import { withName } from '../utils/with-name';
import { BrowserWaiting } from './browser-waiting';
import PasskeyLogin from './passkey-login';

interface SsoLoginProps {
	providers: SsoProvider[];
	/** Passwords are off: only the owner still has a use for the form. */
	ownerOnly: boolean;
	onUsePassword: () => void;
}

/** The sign-in card of a server with single sign-on: providers, then the passkey, then the way to the form. */
export default function SsoLogin({ providers, ownerOnly, onUsePassword }: SsoLoginProps) {
	const { t } = useTranslation();
	const notice = useGetServerInfo().data?.privacy_notice;
	const [reading, setReading] = useState(false);
	const [error, setError] = useState('');
	const sso = useSsoSignIn({ onError: setError, noticeVersion: notice?.version });
	const passkeys = usePasskeys();

	return (
		<div className="space-y-3">
			{sso.waiting ? (
				<BrowserWaiting onCancel={sso.cancel} />
			) : (
				providers.map((p) => (
					<Button key={p.id} type="button" className="h-11 w-full min-w-0 text-base" disabled={sso.busy} onClick={() => void sso.run(p.id)}>
						<span className="truncate">{withName((name) => t('signin.sso_continue', { name }), p.name)}</span>
					</Button>
				))
			)}
			{error && (
				<p role="alert" className="text-center text-sm text-destructive">
					{error}
				</p>
			)}
			{passkeys.available && <PasskeyLogin bare />}
			<div className="pt-1 text-center">
				<button type="button" onClick={onUsePassword} className="text-sm font-medium text-link hover:underline">
					{t(ownerOnly ? 'signin.server_owner' : 'signin.use_password')}
				</button>
			</div>
			{notice && (
				<>
					<p className="text-center text-xs text-muted-foreground">
						{t('signin.sso_notice')}{' '}
						<button type="button" onClick={() => setReading(true)} className="font-medium text-link hover:underline">
							{t('auth.privacy.read')}
						</button>
					</p>
					<Dialog open={reading} onOpenChange={setReading}>
						<DialogContent className="max-w-2xl">
							<DialogHeader>
								<DialogTitle>{t('auth.privacy.title')}</DialogTitle>
								<DialogDescription>{t('auth.privacy.version', { version: notice.version })}</DialogDescription>
							</DialogHeader>
							<div className="max-h-[60vh] overflow-y-auto text-sm">
								<MarkdownText text={notice.text} mode="document" />
							</div>
						</DialogContent>
					</Dialog>
				</>
			)}
		</div>
	);
}
