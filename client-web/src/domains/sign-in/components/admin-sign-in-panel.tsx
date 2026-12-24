import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconClock, IconKey, IconLoader, IconShieldCheck, type CoveIcon } from '@cove-suite/icons';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch } from '@cove-suite/ui';

import { SettingsRow, SettingsSection } from '@/components/settings-group';
import { useAdminConfig, useAdminOverview, useUpdateAdminConfig } from '@/domains/admin/api/use-admin';
import { StepUpDialog } from '@/domains/admin/components/step-up-dialog';
import { isOwnerRole } from '@/domains/admin/lib/roles';
import type { ConfigValue } from '@/domains/admin/types/admin.types';
import { adminErrorMessage } from '@/domains/admin/utils/admin-errors';
import { SERVER_VERSION_KEY } from '@/domains/system/api/use-server-capabilities';
import { useAuthStore } from '@/store/store';
import { securityKey } from '../api/sign-in.api';
import { adminSsoKey } from '../api/sso-admin.api';
import SsoAdminGroup from './sso-admin-group';

const RULES = ['nobody', 'team', 'everyone'];
const DAYS = [0, 3, 7, 14, 30];

function Row({ icon: Icon, title, detail, children }: { icon: CoveIcon; title: string; detail: string; children: React.ReactNode }) {
	return (
		<SettingsRow className="flex-wrap py-3">
			<Icon size={18} className="shrink-0 text-muted-foreground" />
			<div className="min-w-0 flex-1">
				<p className="text-sm font-medium text-foreground">{title}</p>
				<p className="text-xs text-muted-foreground">{detail}</p>
			</div>
			{children}
		</SettingsRow>
	);
}

/** Admin "Sign-in": the sign-in rules and single sign-on. Each change is saved at once. */
export default function AdminSignInPanel() {
	const { t } = useTranslation();
	const qc = useQueryClient();
	const role = useAuthStore((s) => s.user?.server_role);
	const config = useAdminConfig();
	const overview = useAdminOverview();
	const save = useUpdateAdminConfig();
	// A change to an owner-only setting waits for the password.
	const [pending, setPending] = useState<Record<string, ConfigValue> | null>(null);

	if (!config.data) return <IconLoader className="animate-spin text-muted-foreground" />;

	const setting = (key: string) => config.data.settings.find((s) => s.key === key);
	const passkeys = setting('security.passkeys');
	const rule = setting('security.require_protection');
	const days = setting('security.protection_days');
	// Only servers with single sign-on have it, and only admins and the owner may manage it.
	const passwords = setting('security.password_sign_in');
	const manages = role === 'admin' || isOwnerRole(role);
	const available = (config.data.passkeys_available ?? overview.data?.passkeys_available) !== false;
	const locked = (s: { owner_only: boolean }) => save.isPending || (s.owner_only && !isOwnerRole(role));

	const apply = async (changes: Record<string, ConfigValue>, password?: string) => {
		await save.mutateAsync({ changes, password });
		toast.success(t('admin.config.saved'));
		void qc.invalidateQueries({ queryKey: SERVER_VERSION_KEY });
		void qc.invalidateQueries({ queryKey: securityKey });
		void qc.invalidateQueries({ queryKey: adminSsoKey });
	};
	const change = (s: { key: string; owner_only: boolean }, value: ConfigValue) => {
		const changes = { [s.key]: value };
		if (s.owner_only) setPending(changes);
		else apply(changes).catch((err) => toast.error(adminErrorMessage(t, err)));
	};

	return (
		<div className="space-y-6">
			<SettingsSection label={t('signin.rules')}>
				{passkeys && (
					<Row icon={IconKey} title={t('signin.passkeys')} detail={t(available ? 'signin.rules_passkeys_hint' : 'signin.passkeys_need_https')}>
						<Switch
							checked={available && Boolean(passkeys.value)}
							onCheckedChange={(on) => change(passkeys, on)}
							disabled={!available || locked(passkeys)}
							aria-label={t('signin.passkeys')}
						/>
					</Row>
				)}
				{rule && (
					<Row icon={IconShieldCheck} title={t('signin.require_title')} detail={t('signin.require_hint')}>
						<Select value={String(rule.value)} onValueChange={(v) => change(rule, v)} disabled={locked(rule)}>
							<SelectTrigger className="w-44" aria-label={t('signin.require_title')}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{RULES.map((r) => (
									<SelectItem key={r} value={r}>
										{t(`signin.require_${r}`)}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</Row>
				)}
				{days && (
					<Row icon={IconClock} title={t('signin.days_title')} detail={t('signin.days_hint')}>
						<Select
							value={String(days.value)}
							// Sent back as the type it came in: the server may define it as a number or a choice.
							onValueChange={(v) => change(days, typeof days.value === 'number' ? Number(v) : v)}
							disabled={locked(days)}
						>
							<SelectTrigger className="w-44" aria-label={t('signin.days_title')}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{DAYS.map((d) => (
									<SelectItem key={d} value={String(d)}>
										{t(`signin.days_${d}`)}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</Row>
				)}
			</SettingsSection>

			{passwords && manages && (
				<SsoAdminGroup
					passwords={passwords}
					privateNetwork={setting('security.sso_allow_private')}
					locked={locked}
					onChange={change}
					onChanged={() => {
						void config.refetch();
						void qc.invalidateQueries({ queryKey: SERVER_VERSION_KEY });
						void qc.invalidateQueries({ queryKey: securityKey });
					}}
				/>
			)}

			<StepUpDialog
				open={pending !== null}
				onOpenChange={(open) => !open && setPending(null)}
				title={t('admin.config.confirm_title')}
				description={t('admin.config.confirm_description')}
				confirmLabel={t('common.save')}
				onSubmit={({ password }) => apply(pending!, password)}
			/>
		</div>
	);
}
