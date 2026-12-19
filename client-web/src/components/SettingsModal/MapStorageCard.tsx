import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconLoader } from '@cove-suite/icons';
import { IconMapPin } from '@/components/icons/cove-extra-icons';

import { SwitchRow } from '@/components/setting-row';
import { cn } from '@/lib/utils';
import { useMapsInfo } from '@/domains/location/hooks/use-maps-info';
import { MAP_CACHE_SIZES_MB, useMapPrefs } from '@/domains/location/store/map-prefs';
import { clearTileMemory } from '@/domains/location/store/tile-cache';
import { clearStoredTiles, tileCacheUsage } from '@/domains/location/store/tile-persist';

function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * The maps part of Settings > Data & Storage: "Keep maps for offline" (off by default), the size the tile cache may
 * grow to (50, 100 or 250 MB), how much it holds now and a Clear button.
 */
export function MapStorageCard() {
	const { t } = useTranslation();
	const { mapsEnabled, area } = useMapsInfo();
	const offline = useMapPrefs((s) => s.offline);
	const setOffline = useMapPrefs((s) => s.setOffline);
	const cacheMB = useMapPrefs((s) => s.cacheMB);
	const setCacheMB = useMapPrefs((s) => s.setCacheMB);
	const [usage, setUsage] = useState<{ bytes: number; count: number } | null>(null);
	const [clearing, setClearing] = useState(false);

	const refresh = useCallback(async () => setUsage(await tileCacheUsage().catch(() => ({ bytes: 0, count: 0 }))), []);
	useEffect(() => {
		// One-off read of the stored size; the state is set once it is known.
		// eslint-disable-next-line react-hooks/set-state-in-effect
		void refresh();
	}, [refresh]);

	if (!mapsEnabled) return null;

	const clear = async () => {
		setClearing(true);
		try {
			clearTileMemory();
			await clearStoredTiles();
			await refresh();
		} finally {
			setClearing(false);
		}
	};

	return (
		<div className="bg-secondary/40 border border-border/50 rounded-xl p-4 mb-6" data-testid="map-storage">
			<div className="flex items-center justify-between gap-3">
				<div className="flex items-center gap-3 min-w-0">
					<div className="w-8 h-8 shrink-0 rounded-md bg-primary/10 text-link flex items-center justify-center">
						<IconMapPin size={18} />
					</div>
					<div className="min-w-0">
						<div className="text-sm font-medium text-foreground">{t('settings.maps_title')}</div>
						<div className="text-xs text-muted-foreground tabular-nums">
							{usage ? t('settings.maps_used', { size: formatBytes(usage.bytes), count: usage.count }) : t('storage_stats.calculating')}
						</div>
					</div>
				</div>
				<button
					onClick={clear}
					disabled={clearing || !usage || usage.count === 0}
					className="px-2.5 py-1 text-xs font-semibold rounded-md border border-border bg-background hover:bg-accent text-foreground disabled:opacity-40 disabled:pointer-events-none transition cursor-pointer"
				>
					{clearing ? <IconLoader size={12} className="animate-spin" /> : t('settings.clear')}
				</button>
			</div>

			<div className="mt-2 divide-y divide-border/50">
				<SwitchRow
					title={t('settings.maps_offline')}
					description={area.areaCache ? t('settings.maps_offline_hint', { km: area.radiusKm }) : t('settings.maps_offline_unavailable')}
					checked={offline}
					onCheckedChange={setOffline}
				/>
				<div className="flex items-center justify-between gap-4 py-3">
					<div className="min-w-0 text-sm font-medium text-foreground">{t('settings.maps_limit')}</div>
					<div className="flex shrink-0 gap-1" role="radiogroup" aria-label={t('settings.maps_limit')}>
						{MAP_CACHE_SIZES_MB.map((mb) => (
							<button
								key={mb}
								type="button"
								role="radio"
								aria-checked={cacheMB === mb}
								onClick={() => setCacheMB(mb)}
								className={cn(
									'cursor-pointer rounded-md border px-2.5 py-1 text-xs font-semibold tabular-nums transition',
									cacheMB === mb ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-background text-muted-foreground hover:bg-accent',
								)}
							>
								{mb} MB
							</button>
						))}
					</div>
				</div>
			</div>
		</div>
	);
}
