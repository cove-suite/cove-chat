import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconInfo } from '@cove-suite/icons';
import { Button } from '@cove-suite/ui';

import { BASE_URL } from '@/api/client';
import { ModalShell } from '@/components/modal-shell';
import { canInstallBots } from '@/domains/admin/lib/roles';
import type { MarketplaceItem } from '@/domains/admin/types/marketplace.types';
import { localizedText } from '@/domains/admin/utils/marketplace';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/store';
import { isWails } from '@/utils/wails';
import { BrowserOpenURL } from '@/wailsjs/runtime/runtime';
import { appConnectUrl, parseAppAddress } from '../utils/app-address';
import { AppTile } from './app-tile';

/** The app's page opens in a new tab; in the desktop app, in the person's browser. */
const openPage = (url: string) => {
	if (isWails()) BrowserOpenURL(url);
	else window.open(url, '_blank', 'noopener,noreferrer');
};

/** A marketplace entry of kind `app`: nothing is installed, the admin's own app server starts the connection. */
export default function AppEntryDialog({ item, onClose, open = openPage }: { item: MarketplaceItem; onClose: () => void; open?: (url: string) => void }) {
	const { t, i18n } = useTranslation();
	const canInstall = canInstallBots(useAuthStore((s) => s.user?.server_role));
	const id = useId();
	const [address, setAddress] = useState('');
	const [error, setError] = useState('');
	const text = localizedText(item, i18n.language);
	const subtitle = `${t(`admin.marketplace.categories.${item.category}`, { defaultValue: item.category })} · ${t('admin.marketplace.own_server')}`;

	const proceed = () => {
		const origin = parseAppAddress(address);
		const url = origin && appConnectUrl(origin, item.connect_path ?? '', new URL(BASE_URL || window.location.origin).origin);
		if (!url) {
			setError(t('appconnect.market_invalid'));
			return;
		}
		open(url);
		onClose();
	};

	return (
		<ModalShell
			open
			onOpenChange={(o) => !o && onClose()}
			title={text.name}
			description={subtitle}
			size="lg"
			chromeless
			hideClose
			footer={
				<>
					<Button variant="outline" onClick={onClose}>
						{t('common.close')}
					</Button>
					{canInstall && (
						<Button disabled={!item.compatible} onClick={proceed}>
							{t('appconnect.market_continue')}
						</Button>
					)}
				</>
			}
		>
			<div className="space-y-5 p-6">
				<div aria-hidden className="flex items-center gap-4">
					{item.avatar_url ? (
						<img src={item.avatar_url} alt="" width={52} height={52} className="h-[52px] w-[52px] shrink-0 rounded-xl bg-secondary" />
					) : (
						<AppTile name={text.name} size={52} />
					)}
					<div className="min-w-0 break-words">
						<div className="text-lg font-bold text-foreground">{text.name}</div>
						<div className="text-xs text-muted-foreground">{subtitle}</div>
					</div>
				</div>
				{!canInstall && <p className="text-xs text-muted-foreground">{t('admin.bot_packages.blocked.admin_required')}</p>}
				{!item.compatible && (
					<p role="alert" className="rounded-lg bg-secondary px-3 py-2 text-sm text-foreground">
						{t('admin.marketplace.needs_newer_server', { version: item.min_server_version })}
					</p>
				)}
				<p className="whitespace-pre-line text-[15px] leading-relaxed text-foreground">{text.long}</p>
				<div className="space-y-1.5">
					<label htmlFor={`${id}-address`} className="block text-[13px] font-semibold text-foreground">
						{t('appconnect.market_address', { name: text.name })}
					</label>
					<div
						dir="ltr"
						className={cn(
							'flex h-11 items-center gap-0.5 rounded-md border bg-background px-3 text-[15px] focus-within:ring-2 focus-within:ring-ring',
							error ? 'border-destructive' : 'border-field',
						)}
					>
						{!address.includes('://') && (
							<span aria-hidden className="text-muted-foreground">
								https://
							</span>
						)}
						<input
							id={`${id}-address`}
							value={address}
							onChange={(e) => {
								setAddress(e.target.value);
								setError('');
							}}
							onKeyDown={(e) => e.key === 'Enter' && canInstall && item.compatible && proceed()}
							disabled={!canInstall}
							aria-invalid={!!error}
							aria-describedby={error ? `${id}-error` : undefined}
							inputMode="url"
							autoComplete="off"
							autoCapitalize="none"
							autoCorrect="off"
							spellCheck={false}
							className="min-w-0 flex-1 bg-transparent outline-none disabled:opacity-60"
						/>
					</div>
					{error && (
						<p id={`${id}-error`} role="alert" className="text-[13px] text-destructive">
							{error}
						</p>
					)}
				</div>
				<div className="flex items-start gap-3 rounded-lg bg-secondary px-4 py-3 text-sm leading-relaxed text-foreground">
					<IconInfo size={18} className="mt-0.5 shrink-0" aria-hidden />
					<span className="min-w-0">{t('appconnect.market_note', { name: text.name })}</span>
				</div>
			</div>
		</ModalShell>
	);
}
