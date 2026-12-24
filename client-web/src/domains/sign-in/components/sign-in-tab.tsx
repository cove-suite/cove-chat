import { lazy, Suspense, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@cove-suite/ui';
import { IconFileText, IconLoader, IconLock, IconSmartphone, type CoveIcon } from '@cove-suite/icons';

import { ModalShell } from '@/components/modal-shell';
import { SettingsRow, SettingsSection } from '@/components/settings-group';
import { StepUpDialog } from '@/domains/admin/components/step-up-dialog';
import { PasswordForm } from '@/domains/users/components/password-form';
import { formatDay } from '../utils/days';
import PasskeySection from './passkey-section';
import SsoSection from './sso-section';
import { apiGetSecurity, apiNewRecoveryCodes, apiSetPassword, apiTwoFactorDisable, apiTwoFactorSetup, securityKey } from '../api/sign-in.api';

// The setup dialog brings the QR package, so it loads when first opened.
const SetupDialog = lazy(() => import('./setup-dialog'));
const RecoveryCodesDialog = lazy(() => import('./recovery-codes-dialog'));

type Confirm = 'setup' | 'off' | 'codes';

function Row({ icon: Icon, title, detail, children }: { icon: CoveIcon; title: string; detail?: string; children: ReactNode }) {
	return (
		<SettingsRow className="py-3">
			<Icon size={18} className="shrink-0 text-muted-foreground" />
			<div className="min-w-0 flex-1">
				<p className="text-sm font-medium text-foreground">{title}</p>
				{detail && <p className="text-xs text-muted-foreground">{detail}</p>}
			</div>
			{children}
		</SettingsRow>
	);
}

/** Settings "Sign-in": passkeys, two-step sign-in, single sign-on and the password. */
export default function SignInTab() {
	const { t, i18n } = useTranslation();
	const qc = useQueryClient();
	const security = useQuery({ queryKey: securityKey, queryFn: apiGetSecurity, staleTime: 0 });
	const [confirm, setConfirm] = useState<Confirm | null>(null);
	const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
	const [codes, setCodes] = useState<string[] | null>(null);
	const [changingPassword, setChangingPassword] = useState(false);
	const [settingPassword, setSettingPassword] = useState(false);

	const refresh = () => void qc.invalidateQueries({ queryKey: securityKey });
	const data = security.data;
	const hasPassword = data?.has_password !== false;
	const changed = formatDay(data?.password_changed_at, i18n.language);

	const confirmed = async (password: string) => {
		try {
			if (confirm === 'setup') setSetup(await apiTwoFactorSetup(password));
			else if (confirm === 'codes') setCodes((await apiNewRecoveryCodes(password)).recovery_codes);
			else {
				await apiTwoFactorDisable(password);
				toast.success(t('signin.turned_off'));
			}
		} finally {
			refresh();
		}
	};

	return (
		<div className="mx-auto w-full max-w-[580px] space-y-6 pb-8 animate-in fade-in slide-in-from-right-4 rtl:slide-in-from-left-4 duration-300">
			<h2 className="text-2xl font-semibold tracking-tight text-foreground">{t('signin.title')}</h2>

			{!data ? (
				security.isError ? (
					<div className="flex flex-col items-start gap-3">
						<p role="alert" className="text-sm text-destructive">
							{t('signin.load_failed')}
						</p>
						<Button variant="outline" size="sm" onClick={() => void security.refetch()}>
							{t('signin.retry')}
						</Button>
					</div>
				) : (
					<IconLoader size={18} className="animate-spin text-muted-foreground" />
				)
			) : (
				<>
					<PasskeySection passkeys={data.passkeys ?? []} onChanged={refresh} />

					<SettingsSection label={t('signin.two_step')}>
						<Row
							icon={IconSmartphone}
							title={t('signin.app_title')}
							detail={t(data.two_factor.enabled ? 'signin.app_on' : 'signin.app_off')}
						>
							<Button variant="outline" size="sm" onClick={() => setConfirm(data.two_factor.enabled ? 'off' : 'setup')}>
								{t(data.two_factor.enabled ? 'signin.turn_off' : 'signin.set_up')}
							</Button>
						</Row>
						{data.two_factor.enabled && (
							<Row
								icon={IconFileText}
								title={t('signin.recovery_title')}
								detail={t('signin.recovery_left', { count: data.two_factor.recovery_left })}
							>
								<Button variant="outline" size="sm" onClick={() => setConfirm('codes')}>
									{t('signin.new_codes')}
								</Button>
							</Row>
						)}
					</SettingsSection>

					{Boolean(data.sso?.length) && <SsoSection providers={data.sso!} onChanged={refresh} />}

					<SettingsSection label={t('signin.password')}>
						<Row
							icon={IconLock}
							title={t('signin.password')}
							detail={changed ? t('signin.password_changed', { date: changed }) : undefined}
						>
							<Button variant="outline" size="sm" onClick={() => (hasPassword ? setChangingPassword(true) : setSettingPassword(true))}>
								{t(hasPassword ? 'signin.change' : 'signin.set_password')}
							</Button>
						</Row>
					</SettingsSection>
				</>
			)}

			<StepUpDialog
				open={confirm !== null}
				onOpenChange={(open) => !open && setConfirm(null)}
				title={confirm ? t(`signin.confirm_${confirm}_title`) : ''}
				description={confirm ? t(`signin.confirm_${confirm}_description`) : ''}
				confirmLabel={t(confirm === 'off' ? 'signin.turn_off' : 'common.confirm')}
				destructive={confirm === 'off'}
				onSubmit={({ password }) => confirmed(password)}
			/>

			<StepUpDialog
				open={settingPassword}
				onOpenChange={setSettingPassword}
				title={t('signin.set_password')}
				description={t('signin.set_password_description')}
				confirmLabel={t('common.save')}
				needsNewPassword
				onSubmit={async ({ newPassword }) => {
					await apiSetPassword(newPassword);
					toast.success(t('signin.password_set_toast'));
					refresh();
				}}
			/>

			<Suspense fallback={null}>
				{setup && (
					<SetupDialog
						secret={setup.secret}
						uri={setup.uri}
						onClose={() => setSetup(null)}
						onEnabled={(recovery) => {
							setSetup(null);
							setCodes(recovery);
							refresh();
						}}
					/>
				)}
				{codes && <RecoveryCodesDialog codes={codes} onDone={() => setCodes(null)} />}
			</Suspense>

			<ModalShell
				open={changingPassword}
				onOpenChange={setChangingPassword}
				title={t('settings.password_change')}
				size="md"
				bodyClassName="px-2 py-2"
			>
				<div className="divide-y divide-border/60">
					<PasswordForm
						onChanged={() => {
							setChangingPassword(false);
							toast.success(t('signin.password_updated'));
							refresh();
						}}
					/>
				</div>
			</ModalShell>
		</div>
	);
}
