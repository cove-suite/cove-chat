import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconLoader, IconMoreVertical, IconRefresh, IconSettings, IconTrash, IconUpload } from '@cove-suite/icons';
import {
	Button,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
	EmptyState,
	Switch,
	Tabs,
	TabsList,
	TabsTrigger,
} from '@cove-suite/ui';

import { ConfirmModal } from '@/components/ConfirmModal';
import { BotPackageDetail } from '@/domains/admin/components/bot-package-detail';
import { BotPackageUpload } from '@/domains/admin/components/bot-package-upload';
import { MarketplaceDetail } from '@/domains/admin/components/marketplace-detail';
import { StepUpDialog } from '@/domains/admin/components/step-up-dialog';
import { botPackagePatch, botPackageUninstall } from '@/domains/admin/api/bot-packages.api';
import { marketplaceUninstall } from '@/domains/admin/api/marketplace.api';
import { adminDeletePack, adminUpdatePack } from '@/domains/admin/api/packs-admin.api';
import { useAdminPacks } from '@/domains/admin/api/use-admin-packs';
import { useBotPackages } from '@/domains/admin/api/use-bot-packages';
import { useMarketplaceInstalled, useMarketplaceList, useRefreshMarketplace } from '@/domains/admin/api/use-marketplace';
import { apiUpdateBot } from '@/domains/bots/api/bots.api';
import { VerifiedBadge } from '@/domains/bots/components/verified-badge';
import { enterFromSide } from '@/lib/motion/side';
import { pluginRemove, pluginSwitch, usePluginChange, usePlugins, type PluginItem } from '../api/plugins.api';
import { usePluginsNav } from '../nav';
import '../strings/register';
import { capitalise, joinList, pluginErrorMessage } from '../utils';
import { PluginIcon, type PluginKind } from './plugin-icon';
import { PluginUpload } from './plugin-upload';

const FILTERS = ['all', 'bots', 'themes', 'packs'] as const;
type Filter = (typeof FILTERS)[number];

const MATCHES: Record<Filter, (i: PluginItem) => boolean> = {
	all: () => true,
	bots: (i) => i.parts.bot,
	themes: (i) => i.parts.themes > 0,
	packs: (i) => i.parts.stickers > 0 || i.parts.emoji > 0,
};

function kindOf({ source, parts }: PluginItem): PluginKind {
	if (source === 'manual') return 'stickers';
	if (source !== 'plugin') return 'bot';
	const only = [parts.bot && 'bot', parts.themes > 0 && 'theme', (parts.stickers > 0 || parts.emoji > 0) && 'stickers'].filter(Boolean);
	return only.length === 1 ? (only[0] as PluginKind) : 'plugin';
}

type Open =
	| { kind: 'add' }
	| { kind: 'update' | 'settings' | 'remove' | 'password'; item: PluginItem }
	| { kind: 'bot-file'; file: File };

/**
 * Server admin > Plugins: everything that extends the server on one list. Admins and the owner add, update and remove;
 * moderators see the list and can only switch things off.
 */
export function PluginsPanel() {
	const { t } = useTranslation();
	const list = usePlugins();
	const bots = useBotPackages();
	const packs = useAdminPacks();
	const refresh = useRefreshMarketplace();
	const target = usePluginsNav((s) => s.target);
	const [filter, setFilter] = useState<Filter>('all');
	const [open, setOpen] = useState<Open | null>(null);
	const rows = useRef<HTMLUListElement>(null);

	const change = usePluginChange(async ({ item, enabled, password }: { item: PluginItem; enabled: boolean; password?: string }) => {
		if (item.source === 'plugin') await pluginSwitch(item.id, enabled, password);
		else if (item.source === 'package') await botPackagePatch(item.id, { enabled, password });
		else if (item.source === 'marketplace') await apiUpdateBot(item.id, { disabled: !enabled });
		else await adminUpdatePack(item.id, { enabled });
	});
	const removal = usePluginChange(async (item: PluginItem) => {
		if (item.source === 'plugin') await pluginRemove(item.id);
		else if (item.source === 'package') await botPackageUninstall(item.id);
		else if (item.source === 'marketplace') await marketplaceUninstall(item.id);
		else await adminDeletePack(item.id);
	});

	const found = Boolean(list.data) && Boolean(target?.id);
	useEffect(() => {
		if (found) rows.current?.querySelector('[data-target]')?.scrollIntoView?.({ block: 'center' });
	}, [found, target]);

	if (list.isLoading) return <IconLoader className="animate-spin text-muted-foreground" />;
	const data = list.data;
	if (!data) return <p className="text-sm text-muted-foreground">{list.error ? pluginErrorMessage(t, list.error) : t('plugins.load_failed')}</p>;

	const items = data.items.filter(MATCHES[filter]);
	const policy = bots.data?.policy;
	/** The uploaded bot behind a row: the package itself, or the one a plugin brought. */
	const botOf = (item: PluginItem) => bots.data?.items.find((b) => (item.source === 'plugin' ? b.plugin_id === item.id : b.bot_id === item.id));
	const stickerCount = (item: PluginItem) =>
		(packs.data?.items ?? []).filter((p) => (item.source === 'manual' ? p.id === item.id : p.plugin_id === item.id)).reduce((n, p) => n + p.item_count, 0);
	const close = () => setOpen(null);

	const done = (item: PluginItem, enabled: boolean) => toast.success(t(enabled ? 'plugins.turned_on' : 'plugins.turned_off', { name: item.name }));
	const toggle = async (item: PluginItem, enabled: boolean) => {
		if (enabled && item.needs_password) return setOpen({ kind: 'password', item });
		try {
			await change.mutateAsync({ item, enabled });
			done(item, enabled);
		} catch (err) {
			toast.error(pluginErrorMessage(t, err));
		}
	};
	const remove = async (item: PluginItem) => {
		try {
			await removal.mutateAsync(item);
			toast.success(t('plugins.removed', { name: item.name }));
		} catch (err) {
			toast.error(pluginErrorMessage(t, err));
		}
	};
	const check = async (item: PluginItem) => {
		if (item.source !== 'marketplace') return setOpen({ kind: 'update', item });
		try {
			const catalog = await refresh.mutateAsync();
			const newer = catalog.items.some((c) => c.installs.some((i) => i.bot_id === item.id && i.update_available));
			await list.refetch();
			if (newer) setOpen({ kind: 'settings', item });
			else toast.success(t('plugins.up_to_date', { name: item.name }));
		} catch (err) {
			toast.error(pluginErrorMessage(t, err));
		}
	};
	const pickFilter = (next: string) => {
		const step = FILTERS.indexOf(next as Filter) - FILTERS.indexOf(filter);
		setFilter(next as Filter);
		if (rows.current) enterFromSide(rows.current, step);
	};

	const item = open && 'item' in open ? open.item : null;
	const botDetail = open?.kind === 'settings' && item && item.source !== 'marketplace' ? (botOf(item) ?? null) : null;

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h3 className="text-lg font-semibold text-foreground">{t('plugins.title')}</h3>
				{data.can_install && (
					<Button onClick={() => setOpen({ kind: 'add' })}>
						<IconUpload />
						{t('plugins.add')}
					</Button>
				)}
			</div>

			<Tabs value={filter} onValueChange={pickFilter}>
				<TabsList className="flex h-auto flex-wrap justify-start gap-4 bg-transparent p-0">
					{FILTERS.map((f) => (
						<TabsTrigger
							key={f}
							value={f}
							className="rounded-none border-b-2 border-transparent px-0.5 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
						>
							{t(`plugins.tab_${f}`, { n: data.items.length })}
						</TabsTrigger>
					))}
				</TabsList>
			</Tabs>

			{items.length === 0 ? (
				<EmptyState title={t('plugins.empty')} />
			) : (
				<ul ref={rows} className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
					{items.map((row) => (
						<Row
							key={`${row.source}:${row.id}`}
							item={row}
							stickers={stickerCount(row)}
							marked={row.source === 'plugin' && row.id === target?.id}
							canInstall={data.can_install}
							busy={change.isPending || removal.isPending || refresh.isPending}
							hasSettings={row.source === 'marketplace' || Boolean(botOf(row))}
							onToggle={(on) => void toggle(row, on)}
							onSettings={() => setOpen({ kind: 'settings', item: row })}
							onCheck={() => void check(row)}
							onRemove={() => setOpen({ kind: 'remove', item: row })}
						/>
					))}
				</ul>
			)}

			{open?.kind === 'add' && <PluginUpload onClose={close} onBotFile={policy ? (file) => setOpen({ kind: 'bot-file', file }) : undefined} />}
			{open?.kind === 'bot-file' && policy && <BotPackageUpload open onClose={close} policy={policy} initialFile={open.file} />}
			{open?.kind === 'update' && item?.source === 'plugin' && <PluginUpload update={item} onClose={close} />}
			{open?.kind === 'update' && item?.source === 'package' && policy && (
				<BotPackageUpload open onClose={close} policy={policy} updateBotId={item.id} updatePackageId={botOf(item)?.package_id} />
			)}
			{botDetail && policy && (
				<BotPackageDetail
					item={botDetail}
					policy={policy}
					canInstall={data.can_install}
					owned={item?.source === 'plugin'}
					onClose={() => {
						close();
						void list.refetch();
					}}
				/>
			)}
			{open?.kind === 'settings' && item?.source === 'marketplace' && (
				<MarketSettings
					botId={item.id}
					onClose={() => {
						close();
						void list.refetch();
					}}
				/>
			)}
			{open?.kind === 'remove' && item && (
				<ConfirmModal
					isOpen
					onClose={close}
					onConfirm={() => void remove(item)}
					title={t('plugins.remove.title', { name: item.name })}
					message={t(item.source === 'plugin' ? 'plugins.remove.plugin' : item.source === 'manual' ? 'plugins.remove.pack' : 'plugins.remove.bot')}
					confirmText={t('plugins.menu.remove')}
					variant="danger"
				/>
			)}
			{open?.kind === 'password' && item && (
				<StepUpDialog
					open
					onOpenChange={(o) => !o && close()}
					title={t('plugins.password_title')}
					description={t('plugins.password_description', { name: item.name })}
					confirmLabel={t('plugins.turn_on')}
					onSubmit={async ({ password }) => {
						await change.mutateAsync({ item, enabled: true, password });
						done(item, true);
					}}
				/>
			)}
		</div>
	);
}

interface RowProps {
	item: PluginItem;
	/** Stickers in its packs; 0 while unknown. */
	stickers: number;
	marked: boolean;
	canInstall: boolean;
	busy: boolean;
	hasSettings: boolean;
	onToggle: (on: boolean) => void;
	onSettings: () => void;
	onCheck: () => void;
	onRemove: () => void;
}

function Row({ item, stickers, marked, canInstall, busy, hasSettings, onToggle, onSettings, onCheck, onRemove }: RowProps) {
	const { t, i18n } = useTranslation();
	const { parts, source } = item;
	const packs = stickers > 0 ? t('plugins.count.stickers', { count: stickers }) : t('plugins.count.packs', { count: parts.stickers });
	let what: string;
	if (source === 'marketplace') what = t('plugins.row.market');
	else if (source === 'package') what = t('plugins.row.uploaded');
	else if (source === 'manual') what = stickers > 0 ? packs : t('plugins.row.pack');
	else {
		const words = [
			...(parts.bot ? [t('plugins.row.bot')] : []),
			...(parts.themes > 0 ? [parts.themes === 1 ? t('plugins.row.theme') : t('plugins.count.themes', { count: parts.themes })] : []),
			...(parts.stickers > 0 ? [packs] : []),
			...(parts.emoji > 0 ? [t('plugins.count.emoji', { count: parts.emoji })] : []),
		];
		what = joinList(words, i18n.language);
	}
	const line = [capitalise(what, i18n.language), ...(item.version ? [t('plugins.row.version', { version: item.version })] : [])].join('. ');
	// Moderators only switch off, and a marketplace bot is not theirs to switch at all.
	const locked = !canInstall && (!item.enabled || source === 'marketplace');

	return (
		<li data-testid={`plugin-${item.id}`} data-target={marked || undefined} className={`flex items-center gap-3 px-3 py-3 ${marked ? 'bg-secondary' : ''}`}>
			<PluginIcon kind={kindOf(item)} />
			<div className="min-w-0 flex-1">
				<div className="flex items-center gap-1.5">
					<span className="truncate text-sm font-semibold text-foreground">{item.name}</span>
					{item.verified && <VerifiedBadge />}
				</div>
				<div className="line-clamp-2 text-sm text-muted-foreground">{line}</div>
			</div>
			{canInstall && item.update_available && (
				<Button variant="outline" size="sm" onClick={onSettings}>
					{t('plugins.row.update')}
				</Button>
			)}
			<Switch checked={item.enabled} disabled={busy || locked} onCheckedChange={onToggle} aria-label={t('plugins.row.switch', { name: item.name })} />
			{canInstall && (
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={t('plugins.row.menu', { name: item.name })}>
							<IconMoreVertical />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						{hasSettings && (
							<DropdownMenuItem onSelect={onSettings}>
								<IconSettings className="me-2" />
								{t('plugins.menu.settings')}
							</DropdownMenuItem>
						)}
						{source !== 'manual' && (
							<DropdownMenuItem onSelect={onCheck}>
								<IconRefresh className="me-2" />
								{t('plugins.menu.check')}
							</DropdownMenuItem>
						)}
						{source !== 'manual' && <DropdownMenuSeparator />}
						<DropdownMenuItem onSelect={onRemove}>
							<IconTrash className="me-2" />
							{t('plugins.menu.remove')}
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			)}
		</li>
	);
}

/** The marketplace's own dialog for one installed bot. */
function MarketSettings({ botId, onClose }: { botId: string; onClose: () => void }) {
	const catalog = useMarketplaceList();
	const installed = useMarketplaceInstalled();
	const entry = catalog.data?.items.find((c) => c.installs.some((i) => i.bot_id === botId));
	const only = entry ? { ...entry, installs: entry.installs.filter((i) => i.bot_id === botId) } : null;
	return <MarketplaceDetail item={only} installed={installed.data?.items ?? []} onClose={onClose} />;
}
