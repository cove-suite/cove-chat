import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconAtSign } from '@cove-suite/icons';
import { Button, FormField, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch } from '@cove-suite/ui';

import { StepUpDialog } from '@/domains/admin/components/step-up-dialog';
import { SERVER_VERSION_KEY } from '@/domains/system/api/use-server-capabilities';
import { formatClockTime } from '@/utils/datetime';
import {
	apiGetMailServer,
	apiGetMyEmail,
	apiSaveMailServer,
	apiTestMailServer,
	mailServerKey,
	myEmailKey,
	type MailServer,
	type MailServerFields,
} from '../api/email.api';
import '../strings/register';

const SECURITY = ['starttls', 'tls', 'none'];

const toFields = (s: MailServer): MailServerFields => ({
	enabled: s.enabled,
	host: s.host,
	port: s.port || 587,
	security: s.security || 'starttls',
	username: s.username,
	from: s.from,
	server_url: s.server_url,
});

/** Everything a test mail depends on: the switch itself is not part of it. */
const testKey = (f: MailServerFields, smtpPassword: string) => JSON.stringify([f.host, f.port, f.security, f.username, f.from, f.server_url, smtpPassword]);

/** Admin, Settings: the mail server the alerts go through. Admins and the owner only. */
export function EmailAdminGroup() {
	const { t } = useTranslation();
	const info = useQuery({ queryKey: mailServerKey, queryFn: apiGetMailServer });
	if (!info.data) {
		return info.isError ? (
			<p role="alert" className="text-sm text-destructive">
				{t('email.load_failed')}
			</p>
		) : null;
	}
	return <MailServerForm saved={info.data} />;
}

function MailServerForm({ saved }: { saved: MailServer }) {
	const { t } = useTranslation();
	const client = useQueryClient();
	const [draft, setDraft] = useState<Partial<MailServerFields>>({});
	const [smtpPassword, setSmtpPassword] = useState('');
	const [dialog, setDialog] = useState<'save' | 'test' | null>(null);
	const [to, setTo] = useState('');
	const [sent, setSent] = useState<{ key: string; at: string }>();
	// The admin's own address, when they added one, is the usual place for a test.
	const own = useQuery({ queryKey: myEmailKey, queryFn: apiGetMyEmail });

	const before = toFields(saved);
	const fields = { ...before, ...draft };
	const set = (change: Partial<MailServerFields>) => setDraft((d) => ({ ...d, ...change }));
	const key = testKey(fields, smtpPassword);
	const testedAt = sent?.key === key ? sent.at : key === testKey(before, '') ? saved.tested_at : undefined;
	const dirty = smtpPassword !== '' || (Object.keys(before) as (keyof MailServerFields)[]).some((k) => fields[k] !== before[k]);
	// Another server or user never gets the saved password.
	const keepsPassword = saved.has_password && fields.host === before.host && fields.port === before.port && fields.username === before.username;
	const body = (password: string) => ({ ...fields, ...(smtpPassword ? { smtp_password: smtpPassword } : {}), password });

	const text = (name: 'host' | 'username' | 'from' | 'server_url', label: string) => (
		<FormField label={label}>
			{(control) => (
				<Input
					{...control}
					dir="ltr"
					value={fields[name]}
					onChange={(e) => set({ [name]: e.target.value })}
					autoComplete="off"
					autoCapitalize="off"
					spellCheck={false}
				/>
			)}
		</FormField>
	);

	return (
		<div className="my-2 overflow-hidden rounded-xl border border-border bg-card">
			<div className="flex items-center gap-3 border-b border-border px-4 py-3">
				<IconAtSign size={18} className="shrink-0 text-muted-foreground" />
				<div className="min-w-0 flex-1">
					<p className="text-sm font-medium text-foreground">{t('email.admin.title')}</p>
					<p className="text-xs text-muted-foreground">{t('email.admin.hint')}</p>
				</div>
				<Switch checked={fields.enabled} onCheckedChange={(enabled) => set({ enabled })} aria-label={t('email.admin.title')} />
			</div>
			<form
				className="space-y-4 p-4"
				onSubmit={(e) => {
					e.preventDefault();
					if (dirty) setDialog('save');
				}}
			>
				<div className="grid gap-3 sm:grid-cols-2">
					{text('host', t('email.admin.host'))}
					<div role="group" aria-label={t('email.admin.port_security')} className="space-y-1.5">
						<Label asChild>
							<span>{t('email.admin.port_security')}</span>
						</Label>
						<div className="flex gap-2">
							<Input
								className="w-24"
								dir="ltr"
								type="number"
								min={1}
								max={65535}
								aria-label={t('email.admin.port')}
								value={fields.port || ''}
								onChange={(e) => set({ port: Number(e.target.value) })}
							/>
							<Select value={fields.security} onValueChange={(security) => set({ security })}>
								<SelectTrigger className="min-w-0 flex-1" aria-label={t('email.admin.security')}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{SECURITY.map((s) => (
										<SelectItem key={s} value={s}>
											{s === 'none' ? t('email.admin.security_none') : s.toUpperCase()}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					</div>
					{text('username', t('email.admin.username'))}
					<FormField label={t('email.admin.password')}>
						{(control) => (
							<Input
								{...control}
								type="password"
								dir="ltr"
								value={smtpPassword}
								placeholder={keepsPassword ? '••••••••••••' : undefined}
								onChange={(e) => setSmtpPassword(e.target.value)}
								autoComplete="new-password"
							/>
						)}
					</FormField>
					{text('from', t('email.admin.from'))}
					{text('server_url', t('email.admin.server_url'))}
				</div>
				<div className="flex flex-wrap items-center gap-3">
					<Button
						type="button"
						variant="outline"
						disabled={!fields.host}
						onClick={() => {
							setTo((current) => current || own.data?.address || '');
							setDialog('test');
						}}
					>
						{t('email.admin.test')}
					</Button>
					{testedAt && (
						<p role="status" className="text-xs text-muted-foreground">
							{t('email.admin.tested', { time: formatClockTime(testedAt) })}
						</p>
					)}
					<Button type="submit" className="ms-auto" disabled={!dirty}>
						{t('common.save')}
					</Button>
				</div>
			</form>

			<StepUpDialog
				open={dialog === 'save'}
				onOpenChange={(open) => !open && setDialog(null)}
				title={t('admin.config.confirm_title')}
				confirmLabel={t('common.save')}
				onSubmit={async ({ password }) => {
					client.setQueryData(mailServerKey, await apiSaveMailServer(body(password)));
					setDraft({});
					setSmtpPassword('');
					setSent(undefined);
					// Whether the server sends email decides what people see in their settings.
					void client.invalidateQueries({ queryKey: SERVER_VERSION_KEY });
					toast.success(t('admin.config.saved'));
				}}
			/>
			<StepUpDialog
				open={dialog === 'test'}
				onOpenChange={(open) => !open && setDialog(null)}
				title={t('email.admin.test')}
				description={t('email.admin.test_description')}
				confirmLabel={t('email.admin.test')}
				incomplete={!to.trim()}
				onSubmit={async ({ password }) => {
					const { sent_at } = await apiTestMailServer({ ...body(password), to: to.trim() });
					setSent({ key, at: sent_at });
				}}
			>
				<FormField label={t('email.admin.test_to')} required>
					{(control) => (
						<Input {...control} type="email" dir="ltr" value={to} onChange={(e) => setTo(e.target.value)} autoComplete="email" autoFocus />
					)}
				</FormField>
			</StepUpDialog>
		</div>
	);
}
