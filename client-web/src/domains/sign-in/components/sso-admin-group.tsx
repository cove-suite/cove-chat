import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconKey, IconLock, IconMoreVertical, IconPlus } from '@cove-suite/icons';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, IconButton, Switch } from '@cove-suite/ui';

import { SettingsRow, SettingsSection } from '@/components/settings-group';
import { StepUpDialog } from '@/domains/admin/components/step-up-dialog';
import type { ConfigSetting } from '@/domains/admin/types/admin.types';
import { adminSsoKey, apiAdminSso, apiRemoveProvider, type AdminProvider } from '../api/sso-admin.api';
import { useProviderTest } from '../hooks/use-provider-test';
import { withName } from '../utils/with-name';
import SsoProviderDialog from './sso-provider-dialog';

const MAX_PROVIDERS = 5;

interface Props {
	passwords: ConfigSetting;
	privateNetwork?: ConfigSetting;
	locked: (setting: ConfigSetting) => boolean;
	onChange: (setting: ConfigSetting, value: boolean) => void;
	/** Something about the providers changed, so what people can use to sign in may have too. */
	onChanged: () => void;
}

const host = (issuer: string) => {
	try {
		return new URL(issuer).host;
	} catch {
		return issuer;
	}
};

/** Admin, Sign-in: the single sign-on providers and whether passwords still work. */
export default function SsoAdminGroup({ passwords, privateNetwork, locked, onChange, onChanged }: Props) {
	const { t } = useTranslation();
	// The test runs in another tab, so look again on coming back.
	const info = useQuery({ queryKey: adminSsoKey, queryFn: apiAdminSso, refetchOnWindowFocus: 'always' });
	const [editing, setEditing] = useState<AdminProvider | 'new' | null>(null);
	const [removing, setRemoving] = useState<AdminProvider | null>(null);
	const [testing, setTesting] = useState<AdminProvider | null>(null);
	const tester = useProviderTest();

	const data = info.data;
	if (!data) {
		return info.isError ? (
			<p role="alert" className="text-sm text-destructive">
				{t('signin.load_failed')}
			</p>
		) : null;
	}

	const saved = () => {
		void info.refetch();
		onChanged();
	};
	const passwordsOn = Boolean(passwords.value);
	const whyNot = passwordsOn ? data.password_off_error : undefined;

	return (
		<>
			<SettingsSection label={t('signin.sso_admin')}>
				{data.providers.map((p) => (
					<SettingsRow key={p.id} className="py-3">
						<IconKey size={18} className="shrink-0 text-muted-foreground" />
						<div className="min-w-0 flex-1">
							<p dir="auto" className="truncate text-start text-sm font-medium text-foreground">
								{p.name}
							</p>
							<p className="truncate text-xs text-muted-foreground">
								{withName((address) => t('signin.provider_meta', { address, count: p.people }), host(p.issuer))}
							</p>
						</div>
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<IconButton label={t('signin.provider_menu', { name: p.name })}>
									<IconMoreVertical size={18} />
								</IconButton>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end" className="w-40">
								<DropdownMenuItem onSelect={() => setEditing(p)}>{t('signin.edit')}</DropdownMenuItem>
								<DropdownMenuItem onSelect={() => setTesting(p)}>{t('signin.test')}</DropdownMenuItem>
								<DropdownMenuItem className="text-destructive" onSelect={() => setRemoving(p)}>
									{t('signin.remove')}
								</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>
					</SettingsRow>
				))}
				{tester.link && (
					<SettingsRow>
						<a href={tester.link} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-link hover:underline">
							{t('signin.open_test')}
						</a>
					</SettingsRow>
				)}
				{!data.available ? (
					<SettingsRow>
						<p className="text-xs text-muted-foreground">{t('signin.passkeys_need_https')}</p>
					</SettingsRow>
				) : (
					data.providers.length < MAX_PROVIDERS && (
						<button
							type="button"
							onClick={() => setEditing('new')}
							className="flex min-h-[44px] w-full items-center gap-3 px-4 py-2 text-start text-sm font-medium text-link hover:bg-accent/30"
						>
							<IconPlus size={18} className="shrink-0" />
							{t('signin.add_provider')}
						</button>
					)
				)}
				<SettingsRow className="py-3">
					<IconLock size={18} className="shrink-0 text-muted-foreground" />
					<div className="min-w-0 flex-1">
						<p className="text-sm font-medium text-foreground">{t('signin.allow_passwords')}</p>
						<p className="text-xs text-muted-foreground">{t(whyNot ?? 'signin.allow_passwords_hint')}</p>
					</div>
					<Switch
						checked={passwordsOn}
						onCheckedChange={(on) => onChange(passwords, on)}
						disabled={Boolean(whyNot) || locked(passwords)}
						aria-label={t('signin.allow_passwords')}
					/>
				</SettingsRow>
				{privateNetwork && (
					<SettingsRow className="py-3">
						<div className="min-w-0 flex-1 ps-[30px]">
							<p className="text-sm font-medium text-foreground">{t('signin.private_network')}</p>
							<p className="text-xs text-muted-foreground">{t('signin.private_network_hint')}</p>
						</div>
						<Switch
							checked={Boolean(privateNetwork.value)}
							onCheckedChange={(on) => onChange(privateNetwork, on)}
							disabled={locked(privateNetwork)}
							aria-label={t('signin.private_network')}
						/>
					</SettingsRow>
				)}
			</SettingsSection>

			{editing && (
				<SsoProviderDialog
					provider={editing === 'new' ? undefined : editing}
					redirectUri={data.redirect_uri}
					onClose={() => setEditing(null)}
					onSaved={saved}
				/>
			)}
			<StepUpDialog
				open={testing !== null}
				onOpenChange={(open) => !open && setTesting(null)}
				title={t('signin.test_title')}
				description={t('signin.test_description')}
				confirmLabel={t('signin.test')}
				onSubmit={({ password }) => tester.test({ id: testing!.id, issuer: testing!.issuer, client_id: testing!.client_id }, password)}
			/>
			<StepUpDialog
				open={removing !== null}
				onOpenChange={(open) => !open && setRemoving(null)}
				title={t('signin.confirm_remove_title', { name: removing?.name })}
				description={t('signin.remove_provider_description')}
				confirmLabel={t('signin.remove')}
				destructive
				onSubmit={async ({ password }) => {
					await apiRemoveProvider(removing!.id, password);
					toast.success(t('admin.config.saved'));
					saved();
				}}
			/>
		</>
	);
}
