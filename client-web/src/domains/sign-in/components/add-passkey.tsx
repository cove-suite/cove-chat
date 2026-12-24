import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@cove-suite/ui';

import { ModalShell } from '@/components/modal-shell';
import { StepUpDialog } from '@/domains/admin/components/step-up-dialog';
import { isWails } from '@/utils/wails';
import { BrowserOpenURL } from '@/wailsjs/runtime/runtime';
import { apiAddPasskey, apiStartPasskey } from '../api/sign-in.api';
import { createPasskey, isPromptClosed, passkeyDeviceKey, type CreationOptionsJSON, type CredentialJSON } from '../utils/webauthn';

async function askDevice(options: CreationOptionsJSON): Promise<CredentialJSON | null> {
	try {
		return await createPasskey(options);
	} catch (err) {
		if (isPromptClosed(err)) return null;
		const known = (err as Error).name === 'InvalidStateError';
		throw new Error(known ? 'security.errors.passkey_exists' : 'security.errors.passkey_invalid', { cause: err });
	}
}

interface AddPasskeyProps {
	open: boolean;
	onClose: () => void;
	onAdded: () => void;
	/** The server's `app_sign_in_url`: the desktop app adds passkeys on the web client at that address. */
	appSignInUrl?: string;
	/** The desktop app sent the person to the browser. */
	onOpenedBrowser?: () => void;
}

/** Password, then the device. In the desktop app, a short explanation and the web client instead. */
export default function AddPasskey({ open, onClose, onAdded, appSignInUrl, onOpenedBrowser }: AddPasskeyProps) {
	const { t } = useTranslation();

	if (isWails()) {
		return (
			<ModalShell
				open={open}
				onOpenChange={(next) => !next && onClose()}
				title={t('signin.add_passkey')}
				description={t('signin.browser_description')}
				size="sm"
				footer={
					<>
						<Button variant="ghost" onClick={onClose}>
							{t('common.cancel')}
						</Button>
						<Button
							onClick={() => {
								if (appSignInUrl) BrowserOpenURL(new URL(appSignInUrl).origin);
								onOpenedBrowser?.();
								onClose();
							}}
						>
							{t('signin.open_browser')}
						</Button>
					</>
				}
			>
				{null}
			</ModalShell>
		);
	}

	return (
		<StepUpDialog
			open={open}
			onOpenChange={(next) => !next && onClose()}
			title={t('signin.add_passkey')}
			description={t('signin.confirm_add_description')}
			confirmLabel={t('common.confirm')}
			onSubmit={async ({ password }) => {
				const { options, state } = await apiStartPasskey(password);
				const credential = await askDevice(options);
				if (!credential) return;
				await apiAddPasskey(state, credential, t(`signin.${passkeyDeviceKey(credential)}`));
				toast.success(t('signin.passkey_added_toast'));
				onAdded();
			}}
		/>
	);
}
