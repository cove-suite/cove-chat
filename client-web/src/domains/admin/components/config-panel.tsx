import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconHeadphones, IconLoader, IconUsers } from '@cove-suite/icons';

import { Button, Input, Switch, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@cove-suite/ui';
import { SettingRow } from '@/components/setting-row';
import { useAuthStore } from '@/store/store';
import { roomStringsReady } from '@/domains/voice/room/strings/register';
import { EmailAdminGroup } from '@/domains/email/components/email-admin-group';
import { BOT_SETTINGS_PREFIX, canInstallBots, isOwnerRole } from '../lib/roles';
import { useAdminConfig, useUpdateAdminConfig } from '../api/use-admin';
import { adminErrorMessage } from '../utils/admin-errors';
import type { ConfigSetting, ConfigValue } from '../types/admin.types';
import { isPublicOsmTileUrl, parseDomains, sameValue } from '../utils/config-values';
import { ServerRestartControl } from './server-restart-control';
import { StepUpDialog } from './step-up-dialog';

type Draft = Record<string, ConfigValue>;

const ROOM_SIZES = [5, 10, 25, 50, 100];
const SETTING_ICONS: Record<string, React.ReactNode> = {
	'voice.server_room': <IconHeadphones size={18} />,
	'voice.server_room_max': <IconUsers size={18} />,
};

function SettingControl({
	setting,
	value,
	disabled,
	onChange,
}: {
	setting: ConfigSetting;
	value: ConfigValue;
	disabled: boolean;
	onChange: (v: ConfigValue) => void;
}) {
	const { t } = useTranslation();
	const label = t(`admin.config.keys.${setting.key}`, { defaultValue: setting.key });
	// The open room's size is picked from a short list; a value set elsewhere stays in it.
	if (setting.key === 'voice.server_room_max') {
		return (
			<Select value={String(value)} onValueChange={(v) => onChange(Number(v))} disabled={disabled}>
				<SelectTrigger className="w-24" aria-label={label}>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{[...new Set([...ROOM_SIZES, Number(value)])].sort((a, b) => a - b).map((n) => (
						<SelectItem key={n} value={String(n)}>
							{n}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		);
	}
	switch (setting.type) {
		case 'domains':
			return <DomainsInput value={value} disabled={disabled} label={label} onChange={onChange} />;
		case 'bool':
			return <Switch checked={Boolean(value)} onCheckedChange={onChange} disabled={disabled} aria-label={label} />;
		case 'enum':
			return (
				<Select value={String(value)} onValueChange={onChange} disabled={disabled}>
					<SelectTrigger className="w-44" aria-label={label}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{setting.options?.map((o) => (
							<SelectItem key={o} value={o}>
								{o}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			);
		case 'int':
			return (
				<Input
					className="w-32"
					type="number"
					min={setting.min}
					max={setting.max}
					value={String(value)}
					disabled={disabled}
					aria-label={label}
					onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
				/>
			);
		default:
			return (
				<Input
					className="w-56"
					value={String(value)}
					disabled={disabled}
					aria-label={label}
					autoComplete="off"
					autoCorrect="off"
					autoCapitalize="off"
					spellCheck={false}
					onChange={(e) => onChange(e.target.value)}
				/>
			);
	}
}

/** A list of domain names, typed with commas or spaces between them. The text is kept as typed while editing. */
function DomainsInput({
	value,
	disabled,
	label,
	onChange,
}: {
	value: ConfigValue;
	disabled: boolean;
	label: string;
	onChange: (v: ConfigValue) => void;
}) {
	const list = Array.isArray(value) ? value : [];
	const [text, setText] = useState<string | null>(null);
	// The typed text is only used while it still means the current value (discarding changes resets it).
	const shown = text !== null && sameValue(parseDomains(text), list) ? text : list.join(', ');
	return (
		<Input
			className="w-72"
			dir="ltr"
			value={shown}
			disabled={disabled}
			aria-label={label}
			placeholder="chat.example.org"
			autoComplete="off"
			autoCorrect="off"
			autoCapitalize="off"
			spellCheck={false}
			onChange={(e) => {
				setText(e.target.value);
				onChange(parseDomains(e.target.value));
			}}
		/>
	);
}

const isBotSetting = (key: string) => key.startsWith(BOT_SETTINGS_PREFIX);

/** Shown in the Sign-in tab instead. */
const SIGN_IN_KEYS = ['security.passkeys', 'security.require_protection', 'security.protection_days'];

/**
 * Schema-driven editor for config.toml. The server decides which keys exist
 * and which need the owner; this panel never invents a setting.
 */
export function ConfigPanel() {
	const { t } = useTranslation();
	const role = useAuthStore((s) => s.user?.server_role);
	const config = useAdminConfig();
	const save = useUpdateAdminConfig();
	const [draft, setDraft] = useState<Draft>({});
	const [askPassword, setAskPassword] = useState(false);
	// The open room's labels live outside the main translation files.
	const [, setWords] = useState(false);
	useEffect(() => void roomStringsReady().then(() => setWords(true)), []);

	// Registration, sign-in rules and emoji/stickers live in their own tabs (the emoji group has a list setting this form cannot edit).
	// The mail server has its own form in its group, so only the rest of the email settings are plain rows.
	// A server with email alerts lists only this one; the others belong to the form.
	const hasEmail = config.data?.settings.some((s) => s.key === 'email.allow_private') ?? false;
	const settings = (config.data?.settings ?? []).filter(
		(s) =>
			s.key !== 'registration.mode' &&
			s.group !== 'emoji' &&
			!SIGN_IN_KEYS.includes(s.key) &&
			(s.group !== 'email' || s.key === 'email.allow_private'),
	);
	const dirty = settings.filter((s) => s.key in draft && !sameValue(draft[s.key], s.value));
	const needsOwner = dirty.some((s) => s.owner_only);
	const valueOf = (key: string) => (key in draft ? draft[key] : settings.find((s) => s.key === key)?.value);
	// Offline areas need a tile host that allows bulk prefetching; the public OpenStreetMap server does not.
	const osmBlocksAreas = isPublicOsmTileUrl(valueOf('maps.tile_url'));
	const invalid = dirty.some((s) => draft[s.key] === '') || (osmBlocksAreas && valueOf('maps.area_cache') === true);

	const changes = (): Draft => Object.fromEntries(dirty.map((s) => [s.key, draft[s.key]]));

	const onSaved = (restart: string[]) => {
		setDraft({});
		toast.success(t('admin.config.saved'));
		if (restart.length > 0) toast.info(t('admin.config.restart_needed'));
	};

	const run = (password?: string) =>
		save.mutateAsync({ changes: changes(), password }).then((r) => onSaved(r.restart_required));

	if (config.isLoading) return <IconLoader className="animate-spin text-muted-foreground" />;

	const groups = [...new Set(settings.map((s) => s.group))];

	return (
		<div className="space-y-8">
			{groups.map((group) => (
				<section key={group}>
					<h3 className="mb-1 text-sm font-semibold text-foreground">
						{t(`admin.config.groups.${group}`, { defaultValue: group })}
					</h3>
					{group === 'email' && hasEmail && (isOwnerRole(role) || role === 'admin') && <EmailAdminGroup />}
					<div className="divide-y divide-border">
						{settings
							.filter((s) => s.group === group)
							.map((s) => (
								<SettingRow
									key={s.key}
										icon={SETTING_ICONS[s.key]}
										// Wide inputs (w-56 / w-72) drop under their title on a phone instead of pushing the page wider than the screen.
										className={s.type === 'bool' ? undefined : 'flex-wrap'}
									title={t(`admin.config.keys.${s.key}`, { defaultValue: s.key })}
									description={[
										// When the warning below shows, it replaces the general hint so the rule is not said twice.
										s.key === 'maps.area_cache' && osmBlocksAreas ? '' : t(`admin.config.hint_${s.key.replace('.', '_')}`, { defaultValue: '' }),
										s.owner_only ? t('admin.config.owner_only') : '',
										isBotSetting(s.key) && !canInstallBots(role) ? t('admin.config.admins_only') : '',
										s.restart_required ? t('admin.config.needs_restart') : '',
										s.key === 'maps.area_cache' && osmBlocksAreas ? t('admin.config.area_cache_needs_host') : '',
									]
										.filter(Boolean)
										.join(' · ')}
								>
									<SettingControl
										setting={s}
										value={s.key in draft ? draft[s.key] : s.value}
										disabled={
											(s.owner_only && !isOwnerRole(role)) ||
											(isBotSetting(s.key) && !canInstallBots(role)) ||
											// Off stays reachable (a server that moved back to the public host can turn it off); on does not.
											(s.key === 'maps.area_cache' && osmBlocksAreas && valueOf(s.key) !== true)
										}
										onChange={(v) => setDraft((d) => ({ ...d, [s.key]: v }))}
									/>
								</SettingRow>
							))}
					</div>
					{group === 'calls' && <ServerRestartControl variant="inline" />}
				</section>
			))}

			<div className="flex gap-2">
				<Button
					disabled={dirty.length === 0 || invalid || save.isPending}
					onClick={() => (needsOwner ? setAskPassword(true) : run().catch((err) => toast.error(adminErrorMessage(t, err))))}
				>
					{t('common.save')}
				</Button>
				<Button variant="ghost" disabled={dirty.length === 0} onClick={() => setDraft({})}>
					{t('admin.config.discard')}
				</Button>
			</div>

			<StepUpDialog
				open={askPassword}
				onOpenChange={setAskPassword}
				title={t('admin.config.confirm_title')}
				description={t('admin.config.confirm_description')}
				confirmLabel={t('common.save')}
				onSubmit={({ password }) => run(password)}
			/>
		</div>
	);
}
