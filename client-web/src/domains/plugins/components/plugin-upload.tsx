import { Suspense, useState, type ComponentType, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconBot, IconLoader, IconPalette, IconSticker, IconWarning } from '@cove-suite/icons';
import { Button, FormField, Input } from '@cove-suite/ui';

import { ModalShell } from '@/components/modal-shell';
import { BotPackagePermissions } from '@/domains/admin/components/bot-package-permissions';
import { DropZone } from '@/domains/admin/components/bot-package-upload';
import { MarketplaceConfigForm } from '@/domains/admin/components/marketplace-config-form';
import { buildPackageConfig, diffIsEmpty, firstMissing, isPackageFile, secretState } from '@/domains/admin/utils/bot-packages';
import { configErrorDetails, initialDraft, type MarketplaceDraft } from '@/domains/admin/utils/marketplace';
import { lazySignIn } from '@/domains/sign-in/lazy';
import { pluginInspect, pluginInstall, pluginUpdate, usePluginChange, usePlugins, type PluginInspect } from '../api/plugins.api';
import { joinList, PLUGIN_EXTENSION, pluginErrorMessage } from '../utils';
import { PluginIcon } from './plugin-icon';

const ConfirmWithoutPassword = lazySignIn(() => import('@/domains/sign-in/components/confirm-without-password'));

const BLOCKED = {
	uploads_disabled: 'admin.errors.bot_uploads_disabled',
	code_disabled: 'admin.errors.bot_code_disabled',
	limit_reached: 'admin.errors.bot_package_limit',
};

interface Props {
	/** Updating this plugin; without it, adding one. */
	update?: { id: string; name: string };
	onClose: () => void;
	/** A .covebot file was picked: it goes through the bot package dialog. */
	onBotFile?: (file: File) => void;
}

/** Pick a .coveplugin, review what it brings and asks for, then add it. The server checks the whole file again. */
export function PluginUpload({ update, onClose, onBotFile }: Props) {
	const { t } = useTranslation();
	const [picked, setPicked] = useState<{ file: File; info: PluginInspect } | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');

	const pick = async (file: File) => {
		setError('');
		if (onBotFile && isPackageFile(file)) return onBotFile(file);
		if (!file.name.toLowerCase().endsWith(PLUGIN_EXTENSION)) return setError(t('plugins.dialog.not_a_plugin'));
		setBusy(true);
		try {
			const info = await pluginInspect(file);
			if (update && info.id !== update.id) setError(t('plugins.errors.other_plugin'));
			else setPicked({ file, info });
		} catch (err) {
			setError(pluginErrorMessage(t, err));
		} finally {
			setBusy(false);
		}
	};

	if (picked) return <Review file={picked.file} info={picked.info} onClose={onClose} />;
	return (
		<ModalShell
			open
			onOpenChange={(o) => !o && onClose()}
			title={update ? t('plugins.dialog.update_title', { name: update.name }) : t('plugins.dialog.add_title')}
			size="md"
			footer={
				<Button variant="ghost" onClick={onClose}>
					{t('common.cancel')}
				</Button>
			}
		>
			<div className="space-y-3">
				<DropZone
					busy={busy}
					onFile={(f) => void pick(f)}
					accept={onBotFile ? `${PLUGIN_EXTENSION},.covebot` : PLUGIN_EXTENSION}
					prompt={t(onBotFile ? 'plugins.dialog.drop' : 'plugins.dialog.drop_update')}
					chooseLabel={t('plugins.dialog.choose')}
					testId="plugin-input"
				/>
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{error}
					</p>
				)}
			</div>
		</ModalShell>
	);
}

function Part({ Icon, title, children }: { Icon: ComponentType<{ size?: number; className?: string }>; title: string; children: ReactNode }) {
	return (
		<li className="flex gap-3">
			<Icon size={18} className="mt-0.5 shrink-0 text-muted-foreground" />
			<div className="min-w-0 flex-1">
				<div className="text-sm font-semibold text-foreground">{title}</div>
				<div className="text-sm text-muted-foreground">{children}</div>
			</div>
		</li>
	);
}

function Notice({ children }: { children: ReactNode }) {
	return (
		<p role="alert" className="flex items-start gap-3 rounded-lg bg-secondary px-3 py-2.5 text-sm text-foreground">
			<IconWarning size={16} className="mt-0.5 shrink-0 text-destructive" />
			<span>{children}</span>
		</p>
	);
}

function Review({ file, info, onClose }: { file: File; info: PluginInspect; onClose: () => void }) {
	const { t, i18n } = useTranslation();
	const installed = usePlugins().data?.items.find((i) => i.source === 'plugin' && i.id === info.id);
	const { existing, contents } = info;
	// An update of a bot keeps its settings, so only new ones are asked for.
	const keepsBot = Boolean(existing && installed?.parts.bot);
	const fields = keepsBot ? info.settings.filter((s) => existing?.new_settings.includes(s.key)) : info.settings;
	const [draft, setDraft] = useState<MarketplaceDraft>(() => initialDraft(fields));
	const [formError, setFormError] = useState<{ key: string; message: string } | undefined>();
	const [error, setError] = useState('');
	const [password, setPassword] = useState('');
	const [passwordless, setPasswordless] = useState(false);
	const change = usePluginChange((pw: string) => {
		const approval = { sha256: info.sha256, permissions: info.permissions, settings: buildPackageConfig(fields, draft, 'install'), password: pw || undefined };
		return existing ? pluginUpdate(info.id, file, approval) : pluginInstall(file, approval);
	});

	const outdated = existing && !existing.is_update;
	const stop = outdated
		? t(existing.same_version ? 'plugins.dialog.same_version' : 'plugins.dialog.older_version', { version: info.version, installed: existing.version })
		: info.blocked
			? t(BLOCKED[info.blocked])
			: undefined;
	const blocked = Boolean(stop) || info.conflicts.length > 0;
	const asksMore = Boolean(existing && !outdated && !diffIsEmpty(existing.permission_diff));
	const needsPassword = info.needs_password && !passwordless;
	const ready = !blocked && !change.isPending && (!needsPassword || password !== '');
	const title = t(existing ? 'plugins.dialog.update_question' : 'plugins.dialog.add_question', { name: info.name });

	const submit = async () => {
		if (!ready) return;
		const miss = firstMissing(fields, draft);
		if (miss) return setFormError({ key: miss.key, message: t('admin.marketplace.reasons.required') });
		setFormError(undefined);
		setError('');
		try {
			await change.mutateAsync(passwordless ? '' : password);
			toast.success(t(existing ? 'plugins.dialog.updated' : 'plugins.dialog.added', { name: info.name, version: info.version }));
			onClose();
		} catch (err) {
			const d = configErrorDetails(err);
			if (d) {
				const message = t('admin.marketplace.reasons.' + d.reason, { defaultValue: t('admin.marketplace.reasons.invalid') });
				setFormError({ key: d.key, message });
				setError(t('admin.marketplace.config_invalid', { field: d.key, reason: message }));
			} else setError(pluginErrorMessage(t, err));
		}
	};

	const stickers = contents.stickers.reduce((n, p) => n + p.items, 0);
	const packWords = [
		...(stickers > 0 ? [t('plugins.count.stickers', { count: stickers })] : []),
		...(contents.emoji.length > 0 ? [t('plugins.count.emoji', { count: contents.emoji.length })] : []),
	];

	return (
		<ModalShell
			open
			onOpenChange={(o) => !o && !change.isPending && onClose()}
			title={title}
			size="md"
			chromeless
			footer={
				<>
					<Button variant="ghost" disabled={change.isPending} onClick={onClose}>
						{t('common.cancel')}
					</Button>
					<Button disabled={!ready} onClick={() => void submit()}>
						{change.isPending && <IconLoader className="animate-spin" />}
						{t(existing ? 'plugins.dialog.update' : 'plugins.dialog.add')}
					</Button>
				</>
			}
		>
			<form
				className="space-y-4 p-6"
				onSubmit={(e) => {
					e.preventDefault();
					void submit();
				}}
			>
				<div className="flex items-center gap-3 pe-8">
					<PluginIcon kind="plugin" large />
					<div className="min-w-0">
						<div aria-hidden className="break-words text-lg font-semibold text-foreground">
							{title}
						</div>
						<div className="text-sm text-muted-foreground">
							{existing && !outdated
								? t('plugins.dialog.from_to', { installed: existing.version, version: info.version, author: info.author })
								: t('plugins.dialog.by', { version: info.version, author: info.author })}
						</div>
					</div>
				</div>

				{stop && <Notice>{stop}</Notice>}
				{info.conflicts.map((c) => (
					<Notice key={`${c.kind}:${c.name}`}>{t(`plugins.dialog.conflict_${c.kind}`, { name: c.name })}</Notice>
				))}

				<section className="space-y-3">
					<h3 className="text-sm font-semibold text-muted-foreground">{t('plugins.dialog.adds')}</h3>
					<ul className="space-y-3">
						{contents.bot && (
							<Part Icon={IconBot} title={t(contents.bot.has_code ? 'plugins.dialog.bot_code' : 'plugins.dialog.bot')}>
								<BotPackagePermissions permissions={info.permissions} added={keepsBot && asksMore ? existing?.permission_diff : undefined} />
							</Part>
						)}
						{contents.themes.length > 0 && (
							<Part Icon={IconPalette} title={t('plugins.count.themes', { count: contents.themes.length })}>
								{t('plugins.dialog.themes_note')}
							</Part>
						)}
						{packWords.length > 0 && (
							<Part Icon={IconSticker} title={joinList(packWords, i18n.language)}>
								{t('plugins.dialog.packs_note')}
							</Part>
						)}
					</ul>
				</section>

				{asksMore && <Notice>{t('plugins.dialog.new_permissions')}</Notice>}
				{!info.signed && <Notice>{t(info.signature_present ? 'plugins.dialog.unchecked' : 'plugins.dialog.unsigned')}</Notice>}

				{fields.length > 0 && !blocked && (
					<section className="space-y-3">
						<h3 className="text-sm font-semibold text-foreground">{t('admin.marketplace.settings')}</h3>
						<MarketplaceConfigForm
							fields={fields}
							draft={draft}
							disabled={change.isPending}
							error={formError}
							secrets={secretState(fields)}
							onChange={(k, v) => {
								setDraft((d) => ({ ...d, [k]: v }));
								if (formError?.key === k) setFormError(undefined);
							}}
						/>
					</section>
				)}

				{info.needs_password && !blocked && (
					<>
						{needsPassword && (
							<FormField label={t('plugins.dialog.password')}>
								{(c) => <Input {...c} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
							</FormField>
						)}
						<Suspense fallback={null}>
							<ConfirmWithoutPassword onPasswordless={setPasswordless} onConfirmed={() => undefined} />
						</Suspense>
					</>
				)}

				{error && (
					<p role="alert" className="text-sm text-destructive">
						{error}
					</p>
				)}
			</form>
		</ModalShell>
	);
}
