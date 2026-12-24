import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@cove-suite/ui';

import { ModalShell } from '@/components/modal-shell';
import { apiTwoFactorEnable } from '../api/sign-in.api';
import { CODE_LENGTH } from '../utils/digits';
import { CodeInput } from './code-input';
import QrCode from './qr-code';

interface SetupDialogProps {
	secret: string;
	uri: string;
	onClose: () => void;
	onEnabled: (recoveryCodes: string[]) => void;
}

/** Scan, then type the first code. The secret lives only while this is open. */
export default function SetupDialog({ secret, uri, onClose, onEnabled }: SetupDialogProps) {
	const { t } = useTranslation();
	const [code, setCode] = useState('');
	const [error, setError] = useState('');
	const [busy, setBusy] = useState(false);
	const [showKey, setShowKey] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);

	const submit = async () => {
		if (busy || code.length !== CODE_LENGTH) return;
		setBusy(true);
		setError('');
		try {
			onEnabled((await apiTwoFactorEnable(code)).recovery_codes);
		} catch (err) {
			const key = (err as Error).message;
			if (key === 'security.errors.setup_expired') {
				toast.error(t('signin.setup_expired_toast'));
				onClose();
				return;
			}
			setError(t(key, { defaultValue: t('errors.unknown') }));
			setCode('');
			inputRef.current?.focus();
		} finally {
			setBusy(false);
		}
	};

	// The key is shown as well: without a secure context there is no clipboard.
	const copyKey = async () => {
		setShowKey(true);
		try {
			await navigator.clipboard.writeText(secret);
			toast.success(t('signin.key_copied'));
		} catch {
			toast.error(t('signin.copy_failed'));
		}
	};

	return (
		<ModalShell
			open
			onOpenChange={(open) => !open && !busy && onClose()}
			title={t('signin.setup_title')}
			size="md"
			initialFocus={inputRef}
			footer={
				<>
					<Button variant="ghost" onClick={onClose} disabled={busy}>
						{t('common.cancel')}
					</Button>
					<Button onClick={() => void submit()} disabled={busy || code.length !== CODE_LENGTH}>
						{t('signin.turn_on')}
					</Button>
				</>
			}
		>
			<form
				className="space-y-4"
				onSubmit={(e) => {
					e.preventDefault();
					void submit();
				}}
			>
				<div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
					<QrCode value={uri} label={t('signin.qr_label')} />
					<div className="min-w-0 space-y-2 text-sm">
						<p className="text-foreground">{t('signin.setup_scan')}</p>
						<p className="text-muted-foreground">{t('signin.setup_apps')}</p>
						<button type="button" onClick={() => void copyKey()} className="text-start font-medium text-link hover:underline">
							{t('signin.copy_key')}
						</button>
						{showKey && (
							<code dir="ltr" aria-label={t('signin.key_label')} className="block select-all break-all font-mono text-xs text-foreground">
								{secret}
							</code>
						)}
					</div>
				</div>
				<p className="text-sm text-foreground">{t('signin.setup_type')}</p>
				<CodeInput
					ref={inputRef}
					label={t('signin.code_label')}
					value={code}
					onChange={(value) => {
						setCode(value);
						if (value) setError('');
					}}
					busy={busy}
					invalid={Boolean(error)}
					describedBy={error ? 'setup-code-error' : undefined}
				/>
				{error && (
					<p id="setup-code-error" role="alert" className="text-center text-sm text-destructive">
						{error}
					</p>
				)}
			</form>
		</ModalShell>
	);
}
