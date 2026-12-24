import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconCopy } from '@cove-suite/icons';
import { Button, FormField, Input, Switch } from '@cove-suite/ui';

import { ModalShell } from '@/components/modal-shell';
import { StepUpDialog } from '@/domains/admin/components/step-up-dialog';
import { apiAddProvider, apiEditProvider, type AdminProvider, type ProviderFields } from '../api/sso-admin.api';
import { useProviderTest } from '../hooks/use-provider-test';

interface Props {
	/** Absent when adding one. */
	provider?: AdminProvider;
	redirectUri: string;
	onClose: () => void;
	onSaved: () => void;
}

/** "Add a sign-in provider", also used to edit one. Test and Save ask for the admin's confirmation. */
export default function SsoProviderDialog({ provider, redirectUri, onClose, onSaved }: Props) {
	const { t } = useTranslation();
	const [name, setName] = useState(provider?.name ?? '');
	const [issuer, setIssuer] = useState(provider?.issuer ?? '');
	const [clientId, setClientId] = useState(provider?.client_id ?? '');
	const [secret, setSecret] = useState('');
	const [create, setCreate] = useState(provider?.create_accounts ?? true);
	const [pending, setPending] = useState<'test' | 'save' | null>(null);
	const tester = useProviderTest();

	const canTest = Boolean(issuer.trim() && clientId.trim() && (secret || provider?.has_secret));
	const canSave = canTest && Boolean(name.trim());
	const fields = (): ProviderFields => ({
		name: name.trim(),
		issuer: issuer.trim(),
		client_id: clientId.trim(),
		...(secret ? { client_secret: secret } : {}),
		create_accounts: create,
	});

	const confirmed = async (password: string) => {
		if (pending === 'test') {
			const { issuer, client_id, client_secret } = fields();
			await tester.test({ id: provider?.id, issuer, client_id, client_secret }, password);
			return;
		}
		if (provider) await apiEditProvider(provider.id, fields(), password);
		else await apiAddProvider(fields(), password);
		toast.success(t('admin.config.saved'));
		onSaved();
		onClose();
	};

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(redirectUri);
			toast.success(t('signin.copied'));
		} catch {
			toast.error(t('signin.copy_failed'));
		}
	};

	const plain = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'none', spellCheck: false } as const;

	return (
		<>
			<ModalShell
				open={pending === null}
				onOpenChange={(open) => !open && onClose()}
				title={t(provider ? 'signin.edit_provider' : 'signin.add_provider')}
				size="md"
				footer={
					<>
						<Button variant="outline" className="sm:me-auto" disabled={!canTest} onClick={() => setPending('test')}>
							{t('signin.test')}
						</Button>
						<Button variant="ghost" onClick={onClose}>
							{t('common.cancel')}
						</Button>
						<Button disabled={!canSave} onClick={() => setPending('save')}>
							{t('common.save')}
						</Button>
					</>
				}
			>
				<form
					className="space-y-4"
					onSubmit={(e) => {
						e.preventDefault();
						if (canSave) setPending('save');
					}}
				>
					<FormField label={t('signin.provider_name')}>
						{(c) => <Input {...c} dir="auto" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />}
					</FormField>
					<FormField label={t('signin.provider_address')} hint={t('signin.provider_address_hint')}>
						{(c) => <Input {...c} {...plain} dir="ltr" type="url" value={issuer} onChange={(e) => setIssuer(e.target.value)} />}
					</FormField>
					<FormField label={t('signin.client_id')}>
						{(c) => <Input {...c} {...plain} dir="ltr" value={clientId} onChange={(e) => setClientId(e.target.value)} />}
					</FormField>
					<FormField label={t('signin.client_secret')} hint={provider?.has_secret ? t('signin.secret_keep') : undefined}>
						{(c) => (
							<Input {...c} dir="ltr" type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" value={secret} onChange={(e) => setSecret(e.target.value)} />
						)}
					</FormField>
					<div className="space-y-1.5">
						<p className="text-sm font-medium text-foreground">{t('signin.redirect_uri')}</p>
						<div className="flex items-center gap-2 rounded-lg bg-background ps-3">
							<code dir="ltr" className="min-w-0 flex-1 select-all break-all py-2 font-mono text-xs text-foreground">
								{redirectUri}
							</code>
							<Button type="button" variant="ghost" size="icon" aria-label={t('signin.copy')} onClick={() => void copy()}>
								<IconCopy />
							</Button>
						</div>
					</div>
					<div className="flex items-center gap-3">
						<div className="min-w-0 flex-1">
							<p className="text-sm font-medium text-foreground">{t('signin.create_accounts')}</p>
							<p className="text-xs text-muted-foreground">{t('signin.create_accounts_hint')}</p>
						</div>
						<Switch checked={create} onCheckedChange={setCreate} aria-label={t('signin.create_accounts')} />
					</div>
					{tester.link && (
						<a href={tester.link} target="_blank" rel="noopener noreferrer" className="block text-sm font-medium text-link hover:underline">
							{t('signin.open_test')}
						</a>
					)}
				</form>
			</ModalShell>

			<StepUpDialog
				open={pending !== null}
				onOpenChange={(open) => !open && setPending(null)}
				title={t(pending === 'test' ? 'signin.test_title' : 'admin.config.confirm_title')}
				description={t(pending === 'test' ? 'signin.test_description' : 'admin.config.confirm_description')}
				confirmLabel={t(pending === 'test' ? 'signin.test' : 'common.save')}
				onSubmit={({ password }) => confirmed(password)}
			/>
		</>
	);
}
