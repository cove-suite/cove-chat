import '../strings/register';
import { useCallback, useEffect, useRef, useState } from 'react';
import { IconLock, IconMinus, IconPlus, IconSearch } from '@cove-suite/icons';
import { Button, Input, Tabs, TabsList, TabsTrigger } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { IconLocate, IconMapPin, IconNavigation } from '@/components/icons/cove-extra-icons';
import { ModalShell } from '@/components/modal-shell';
import { cn } from '@/lib/utils';
import { apiReversePlace, apiSearchPlaces } from '../api/maps.api';
import { useMapsInfo } from '../hooks/use-maps-info';
import { geolocationAvailable, getCurrentFix, readLastCenter, rememberCenter, type Fix } from '../utils/geolocate';
import { LIVE_DURATIONS, formatCoords, geoErrorKey, shortAddress, type LiveDuration, type LocationDraft, type MapPlace } from '../utils/location';
import { TileMap } from './tile-map';

interface LocationPickerDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** Sends the location; resolves to false when it could not be sent (the dialog stays open). */
	onSend: (draft: LocationDraft) => Promise<boolean>;
}

const WORLD_VIEW = { lat: 30, lng: 15 };

/**
 * The "Share a location" dialog: search and a map with a pin, then three ways to send (my current position, my live
 * position for 15 min, 1 h or 8 h, or the pinned place). The browser's permission prompt appears only when a button
 * that needs the position is pressed. With maps turned off on the server only the first two remain.
 */
export function LocationPickerDialog({ open, onOpenChange, onSend }: LocationPickerDialogProps) {
	const { t } = useTranslation();
	const { mapsEnabled, attribution } = useMapsInfo();
	const [center, setCenter] = useState<{ lat: number; lng: number }>(() => readLastCenter() ?? WORLD_VIEW);
	const [zoom, setZoom] = useState(() => (readLastCenter() ? 14 : 3));
	const [fix, setFix] = useState<Fix | null>(null);
	const [busy, setBusy] = useState<'current' | 'live' | 'pinned' | 'locate' | null>(null);
	const [duration, setDuration] = useState<LiveDuration>(LIVE_DURATIONS[1]);
	const [query, setQuery] = useState('');
	const [results, setResults] = useState<MapPlace[] | null>(null);
	const [searchOff, setSearchOff] = useState(false);
	const [picked, setPicked] = useState<MapPlace | null>(null);
	const [named, setNamed] = useState<{ name: string; address: string } | null>(null);
	const centerRef = useRef(center);
	useEffect(() => {
		centerRef.current = center;
	});

	// Search, 400 ms after the last keystroke.
	const q = query.trim();
	const searchable = open && mapsEnabled && !searchOff && q.length >= 2;
	useEffect(() => {
		if (!searchable) return;
		const ctl = new AbortController();
		const timer = setTimeout(() => {
			apiSearchPlaces(q, centerRef.current, ctl.signal)
				.then((r) => setResults(r))
				.catch((err: { status?: number; name?: string }) => {
					if (ctl.signal.aborted || err?.name === 'CanceledError') return;
					if (err?.status === 404) setSearchOff(true);
					else setResults([]);
				});
		}, 400);
		return () => {
			clearTimeout(timer);
			ctl.abort();
		};
	}, [q, searchable]);

	// Name the pinned place once the map has been still for a moment (the server rounds the position to about 10 m).
	useEffect(() => {
		if (!open || !mapsEnabled || searchOff || picked) return;
		const ctl = new AbortController();
		const timer = setTimeout(() => {
			apiReversePlace(center.lat, center.lng, ctl.signal)
				.then((r) => setNamed(r))
				.catch(() => setNamed(null));
		}, 600);
		return () => {
			clearTimeout(timer);
			ctl.abort();
		};
	}, [center, open, mapsEnabled, searchOff, picked]);

	const move = useCallback((c: { lat: number; lng: number }, z: number) => {
		setCenter(c);
		setZoom(z);
		setPicked(null);
	}, []);

	const locate = async () => {
		setBusy('locate');
		try {
			const f = await getCurrentFix();
			setFix(f);
			setCenter({ lat: f.lat, lng: f.lng });
			setZoom(16);
			setPicked(null);
		} catch (err) {
			toast.error(t(geoErrorKey(err as { code?: number })));
		} finally {
			setBusy(null);
		}
	};

	const send = async (kind: 'current' | 'live' | 'pinned') => {
		setBusy(kind);
		try {
			let draft: LocationDraft;
			if (kind === 'pinned') {
				const place = picked ?? (named ? { ...named, ...center } : null);
				draft = { lat: center.lat, lng: center.lng, name: place?.name, address: place ? shortAddress(place.name, place.address) : undefined };
			} else {
				const f = await getCurrentFix();
				setFix(f);
				draft = { lat: f.lat, lng: f.lng, acc: f.acc, liveMs: kind === 'live' ? duration : undefined };
			}
			if (await onSend(draft)) {
				rememberCenter(draft);
				onOpenChange(false);
			}
		} catch (err) {
			toast.error(t(geoErrorKey(err as { code?: number })));
		} finally {
			setBusy(null);
		}
	};

	const pinnedLine = (() => {
		const place = picked ?? named;
		const label = place ? [place.name, shortAddress(place.name, place.address)].filter(Boolean).join(' · ') : '';
		return label || formatCoords(center.lat, center.lng);
	})();

	const rowIcon = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full';
	const anyBusy = busy !== null;
	const geoOk = geolocationAvailable();

	return (
		<ModalShell open={open} onOpenChange={onOpenChange} title={t('location.picker_title')} size="md" bodyClassName="p-0">
			<div className="flex flex-col">
				{mapsEnabled && !searchOff && (
					<div className="relative px-4 pb-3 pt-4">
						<div className="relative">
							<IconSearch size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
							<Input
								value={query}
								onChange={(e) => setQuery(e.target.value)}
								placeholder={t('location.search_placeholder')}
								aria-label={t('location.search_placeholder')}
								className="ps-9"
								dir="auto"
							/>
						</div>
						{searchable && results && (
							<ul className="absolute inset-x-4 top-full z-20 -mt-2 max-h-56 overflow-auto rounded-xl border border-border bg-popover p-1 shadow-lg" role="listbox">
								{results.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">{t('location.search_none')}</li>}
								{results.map((r, i) => (
									<li key={i}>
										<button
											type="button"
											role="option"
											aria-selected={false}
											className="flex w-full cursor-pointer flex-col rounded-lg px-3 py-2 text-start hover:bg-hover"
											onClick={() => {
												setCenter({ lat: r.lat, lng: r.lng });
												setZoom(16);
												setPicked(r);
												setResults(null);
												setQuery('');
											}}
										>
											<span className="text-sm font-medium text-foreground">{r.name}</span>
											{r.address && <span className="text-xs text-muted-foreground">{r.address}</span>}
										</button>
									</li>
								))}
							</ul>
						)}
					</div>
				)}

				{mapsEnabled ? (
					<TileMap
						interactive
						centerPin
						center={center}
						zoom={zoom}
						onMove={move}
						attribution={attribution}
						className="h-56 w-full"
						aria-label={t('location.map')}
					>
						<div className="absolute end-3 top-3 flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow">
							<button type="button" className="flex h-9 w-9 cursor-pointer items-center justify-center hover:bg-hover" aria-label={t('location.zoom_in')} onClick={() => move(center, Math.min(18, zoom + 1))}>
								<IconPlus size={16} />
							</button>
							<button type="button" className="flex h-9 w-9 cursor-pointer items-center justify-center border-t border-border hover:bg-hover" aria-label={t('location.zoom_out')} onClick={() => move(center, Math.max(2, zoom - 1))}>
								<IconMinus size={16} />
							</button>
						</div>
						<button
							type="button"
							className="absolute bottom-7 end-3 flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-border bg-card shadow hover:bg-hover disabled:opacity-50"
							aria-label={t('location.locate')}
							title={t('location.locate')}
							disabled={anyBusy || !geoOk}
							onClick={() => void locate()}
						>
							<IconLocate size={18} />
						</button>
					</TileMap>
				) : (
					<p className="mx-4 mb-3 rounded-xl border border-border bg-muted/40 px-3 py-2.5 text-sm text-muted-foreground">{t('location.maps_off')}</p>
				)}

				<div className="flex flex-col gap-1 p-2">
					{!geoOk && <p className="px-2 py-1 text-sm text-muted-foreground">{t('location.errors.unsupported')}</p>}
					{geoOk && (
					<div className="flex items-center gap-3 rounded-xl px-2 py-2">
						<span className={cn(rowIcon, 'bg-primary/15 text-primary')}>
							<IconLocate size={20} />
						</span>
						<div className="min-w-0 flex-1">
							<p className="text-sm font-semibold text-foreground">{t('location.current_title')}</p>
							<p className="text-xs text-muted-foreground">
								{busy === 'current' ? t('location.locating') : fix?.acc ? t('location.current_hint', { meters: Math.max(1, Math.round(fix.acc)) }) : t('location.current_hint_unknown')}
							</p>
						</div>
						<Button size="sm" disabled={anyBusy} onClick={() => void send('current')}>
							{t('location.send')}
						</Button>
					</div>

					)}

					{geoOk && (
					<div className="flex flex-col gap-2 rounded-xl bg-muted/50 px-2 py-2">
						<div className="flex items-center gap-3">
							<span className={cn(rowIcon, 'bg-success/15 text-success')}>
								<IconNavigation size={20} />
							</span>
							<div className="min-w-0 flex-1">
								<p className="text-sm font-semibold text-foreground">{t('location.live_title')}</p>
								<p className="text-xs text-muted-foreground">{busy === 'live' ? t('location.locating') : t('location.live_hint')}</p>
							</div>
							<Button size="sm" disabled={anyBusy} onClick={() => void send('live')}>
								{t('location.share')}
							</Button>
						</div>
						<Tabs value={String(duration)} onValueChange={(v) => setDuration(Number(v) as LiveDuration)} className="ps-[3.25rem]">
							<TabsList aria-label={t('location.duration_label')} className="grid w-full max-w-xs grid-cols-3">
								<TabsTrigger value={String(LIVE_DURATIONS[0])}>{t('location.duration_15')}</TabsTrigger>
								<TabsTrigger value={String(LIVE_DURATIONS[1])}>{t('location.duration_60')}</TabsTrigger>
								<TabsTrigger value={String(LIVE_DURATIONS[2])}>{t('location.duration_480')}</TabsTrigger>
							</TabsList>
						</Tabs>
					</div>

					)}

					{mapsEnabled && (
						<div className="flex items-center gap-3 rounded-xl px-2 py-2">
							<span className={cn(rowIcon, 'bg-muted text-foreground')}>
								<IconMapPin size={20} />
							</span>
							<div className="min-w-0 flex-1">
								<p className="text-sm font-semibold text-foreground">{t('location.pinned_title')}</p>
								<p className="truncate text-xs text-muted-foreground" dir="auto">
									{pinnedLine}
								</p>
							</div>
							<Button size="sm" variant="outline" disabled={anyBusy} onClick={() => void send('pinned')}>
								{t('location.send')}
							</Button>
						</div>
					)}
				</div>

				<p className="flex items-center gap-2 px-5 pb-4 pt-1 text-xs text-muted-foreground">
					<IconLock size={14} className="shrink-0" />
					{t('location.privacy')}
				</p>
			</div>
		</ModalShell>
	);
}

export default LocationPickerDialog;
