import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconKey } from '@cove-suite/icons';
import { Button, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from '@cove-suite/ui';

import { useAuthStore } from '@/store/store';
import { isWails } from '@/utils/wails';
import { usePasskeySignIn } from '../hooks/use-passkey-sign-in';
import { usePasskeys } from '../hooks/use-passkeys';
import { CODE_LENGTH } from '../utils/digits';
import { BrowserWaiting } from './browser-waiting';
import { CodeInput } from './code-input';

interface SecondStepProps {
	challenge: string;
	/** What the server accepts as the second step. */
	methods?: string[];
	/** The challenge is too old: go back to the password form. */
	onExpired: () => void;
	onBack: () => void;
}

/** The second step on the sign-in card after a right password: a code, a passkey, or either. */
export default function SecondStep({ challenge, methods = ['code'], onExpired, onBack }: SecondStepProps) {
	const { t } = useTranslation();
	const completeSecondStep = useAuthStore((s) => s.completeSecondStep);
	const [recovery, setRecovery] = useState(false);
	const [code, setCode] = useState('');
	const [error, setError] = useState('');
	const [busy, setBusy] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);
	const sending = useRef(false);
	const passkeys = usePasskeys();
	const passkey = usePasskeySignIn({ challenge, onError: setError, onExpired });
	const takesCode = methods.includes('code');
	const offersPasskey = methods.includes('passkey') && passkeys.available;
	// The desktop app cannot use a passkey as a second step, so it offers the whole passkey sign-in in its place.
	const passkeyLabel = t(isWails() ? 'signin.passkey_instead' : takesCode ? 'signin.use_passkey' : 'signin.passkey_sign_in');

	const submit = async (value: string) => {
		if (sending.current || !value) return;
		sending.current = true;
		setBusy(true);
		setError('');
		try {
			await completeSecondStep(challenge, value);
		} catch (err) {
			const key = (err as Error).message;
			if (key === 'auth.errors.challenge_expired') {
				onExpired();
				return;
			}
			setError(t(key, { defaultValue: t('auth.errors.login_failed') }));
			setCode('');
			inputRef.current?.focus();
		} finally {
			sending.current = false;
			setBusy(false);
		}
	};

	const change = (value: string) => {
		setCode(value);
		if (value) setError('');
	};

	const switchMode = () => {
		setRecovery((v) => !v);
		setCode('');
		setError('');
	};

	return (
		<>
			<CardHeader className="space-y-2 pb-6 text-center">
				<CardTitle className="text-2xl font-bold tracking-wide text-foreground">
					{t(takesCode ? 'signin.enter_title' : 'signin.passkey_step_title')}
				</CardTitle>
				<CardDescription className="text-base text-muted-foreground">
					{t(
						!takesCode
							? 'signin.passkey_step_description'
							: recovery
								? 'signin.recovery_description'
								: 'signin.enter_description',
					)}
				</CardDescription>
			</CardHeader>
			<CardContent>
				{takesCode ? (
					<form
						className="space-y-4"
						onSubmit={(e) => {
							e.preventDefault();
							if (recovery || code.length === CODE_LENGTH) void submit(code.trim());
						}}
					>
						{recovery ? (
							<>
								<div className="space-y-2">
									<Label htmlFor="login-recovery" className="text-xs font-bold uppercase text-muted-foreground">
										{t('signin.recovery_label')}
									</Label>
									<Input
										ref={inputRef}
										id="login-recovery"
										dir="ltr"
										className="font-mono text-base"
										value={code}
										onChange={(e) => change(e.target.value)}
										readOnly={busy}
										autoFocus
										autoComplete="off"
										autoCapitalize="none"
										autoCorrect="off"
										spellCheck={false}
										aria-invalid={Boolean(error) || undefined}
										aria-describedby={error ? 'second-step-error' : undefined}
									/>
								</div>
								<Button type="submit" className="h-11 w-full text-base" disabled={busy || !code.trim()}>
									{busy ? <span className="spinner" /> : t('signin.continue')}
								</Button>
							</>
						) : (
							<CodeInput
								ref={inputRef}
								label={t('signin.code_label')}
								value={code}
								onChange={change}
								onComplete={(value) => void submit(value)}
								busy={busy}
								invalid={Boolean(error)}
								describedBy={error ? 'second-step-error' : undefined}
							/>
						)}
						{error && (
							<p id="second-step-error" role="alert" className="text-center text-sm text-destructive">
								{error}
							</p>
						)}
					</form>
				) : (
					<div className="space-y-4">
						{passkey.waiting ? (
							<BrowserWaiting onCancel={passkey.cancel} />
						) : offersPasskey ? (
							<Button type="button" className="h-11 w-full text-base" autoFocus disabled={passkey.busy} onClick={() => void passkey.run()}>
								<IconKey />
								{passkeyLabel}
							</Button>
						) : (
							passkeys.supported && <p className="text-center text-sm text-muted-foreground">{t('signin.passkey_unsupported')}</p>
						)}
						{error && (
							<p role="alert" className="text-center text-sm text-destructive">
								{error}
							</p>
						)}
					</div>
				)}
				{takesCode && offersPasskey && (
					<div className="mt-4">
						{passkey.waiting ? (
							<BrowserWaiting onCancel={passkey.cancel} />
						) : (
							<Button type="button" variant="outline" className="h-11 w-full text-base" disabled={busy || passkey.busy} onClick={() => void passkey.run()}>
								<IconKey />
								{passkeyLabel}
							</Button>
						)}
					</div>
				)}
				<div className="mt-4 flex justify-center gap-6 text-sm">
					<button type="button" onClick={onBack} disabled={busy} className="font-medium text-muted-foreground hover:text-foreground">
						{t('signin.back')}
					</button>
					{takesCode && (
						<button type="button" onClick={switchMode} disabled={busy} className="font-medium text-link hover:underline">
							{t(recovery ? 'signin.use_app' : 'signin.use_recovery')}
						</button>
					)}
				</div>
			</CardContent>
		</>
	);
}
