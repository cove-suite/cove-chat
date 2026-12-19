import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { IconMapPin } from '@/components/icons/cove-extra-icons';
import { cn } from '@/lib/utils';
import { loadTile } from '../store/tile-cache';
import { MAX_ZOOM, MIN_ZOOM, TILE_SIZE, project, tilePath, unproject, visibleTiles } from '../utils/location';

/** A point drawn on the map. */
export interface MapMarker {
	lat: number;
	lng: number;
	/** `pin` is a place, `dot` a live position, `ghost` the last position of a share that ended. */
	kind: 'pin' | 'dot' | 'ghost';
	/** Accuracy radius in metres, drawn as a soft circle around a `dot`. */
	accuracy?: number;
}

export interface TileMapProps {
	center: { lat: number; lng: number };
	zoom: number;
	markers?: MapMarker[];
	/** Drag, wheel, pinch and keyboard move the map; the parent keeps the state. */
	interactive?: boolean;
	onMove?: (center: { lat: number; lng: number }, zoom: number) => void;
	/** The credit line; always shown. */
	attribution: string;
	/** Draws a fixed pin in the middle (the picker's "pinned place") instead of using markers. */
	centerPin?: boolean;
	/** Draws the tiles in grey (a share that ended). The grey is put on the tiles, not on the whole map, so the map keeps filling its box exactly. */
	grey?: boolean;
	/** Controls drawn in the top and bottom corners (zoom buttons, locate button). */
	children?: React.ReactNode;
	className?: string;
	'aria-label'?: string;
}

/**
 * A small slippy map made of 256 px tiles the server proxies. It draws only what is on screen, loads tiles through
 * the API client, and supports drag, wheel and pinch zoom and the keyboard (arrows pan, + and - zoom). The credit line
 * is always drawn. It is always left-to-right, also in a right-to-left app.
 */
export function TileMap({ center, zoom, markers = [], interactive, onMove, attribution, centerPin, grey, children, className, ...rest }: TileMapProps) {
	const { t } = useTranslation();
	const ref = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState({ w: 320, h: 180 });
	const [urls, setUrls] = useState<Record<string, string | null>>({});

	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const read = () => setSize({ w: Math.max(1, Math.round(el.clientWidth)), h: Math.max(1, Math.round(el.clientHeight)) });
		read();
		if (typeof ResizeObserver === 'undefined') return;
		const ro = new ResizeObserver(read);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);

	const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(zoom)));
	const tiles = useMemo(() => visibleTiles(center, z, size.w, size.h), [center, z, size.w, size.h]);

	useEffect(() => {
		let alive = true;
		for (const tile of tiles) {
			const path = tilePath(tile.z, tile.x, tile.y);
			void loadTile(path).then((url) => {
				if (alive) setUrls((prev) => (prev[path] === url ? prev : { ...prev, [path]: url }));
			});
		}
		return () => {
			alive = false;
		};
	}, [tiles]);

	// ── Gestures ──
	const pointers = useRef(new Map<number, { x: number; y: number }>());
	const gesture = useRef<{ cx: number; cy: number; dist?: number; zoom: number } | null>(null);
	const live = useRef({ center, zoom: z });
	useEffect(() => {
		live.current = { center, zoom: z };
	});

	const emit = useCallback(
		(c: { lat: number; lng: number }, nextZoom: number) => {
			if (!onMove) return;
			onMove({ lat: Math.max(-85, Math.min(85, c.lat)), lng: c.lng }, Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom)));
		},
		[onMove],
	);

	const panBy = useCallback(
		(dx: number, dy: number) => {
			const { center: c, zoom: zz } = live.current;
			const p = project(c.lat, c.lng, zz);
			emit(unproject(p.x - dx, p.y - dy, zz), zz);
		},
		[emit],
	);

	const zoomBy = useCallback(
		(delta: number, at?: { x: number; y: number }) => {
			const { center: c, zoom: zz } = live.current;
			const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zz + delta));
			if (next === zz) return;
			if (!at) return emit(c, next);
			// Keep the point under the cursor where it is.
			const p = project(c.lat, c.lng, zz);
			const wx = p.x + (at.x - size.w / 2);
			const wy = p.y + (at.y - size.h / 2);
			const k = 2 ** (next - zz);
			emit(unproject(wx * k - (at.x - size.w / 2), wy * k - (at.y - size.h / 2), next), next);
		},
		[emit, size.w, size.h],
	);

	const onPointerDown = (e: React.PointerEvent) => {
		if (!interactive) return;
		(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
		pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.current.size === 2) {
			const [a, b] = [...pointers.current.values()];
			gesture.current = { cx: 0, cy: 0, dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: live.current.zoom };
		}
	};
	const onPointerMove = (e: React.PointerEvent) => {
		const prev = pointers.current.get(e.pointerId);
		if (!interactive || !prev) return;
		const next = { x: e.clientX, y: e.clientY };
		pointers.current.set(e.pointerId, next);
		if (pointers.current.size === 1) {
			panBy(next.x - prev.x, next.y - prev.y);
		} else if (pointers.current.size === 2 && gesture.current?.dist) {
			const [a, b] = [...pointers.current.values()];
			const d = Math.hypot(a.x - b.x, a.y - b.y);
			const target = Math.round(gesture.current.zoom + Math.log2(d / gesture.current.dist));
			if (target !== live.current.zoom) zoomBy(target - live.current.zoom);
		}
	};
	const onPointerEnd = (e: React.PointerEvent) => {
		pointers.current.delete(e.pointerId);
		if (pointers.current.size < 2) gesture.current = null;
	};

	// A wheel step zooms once; a trackpad's stream of small deltas is throttled so one swipe is one level.
	const lastWheel = useRef(0);
	useEffect(() => {
		const el = ref.current;
		if (!el || !interactive) return;
		const onWheel = (e: WheelEvent) => {
			e.preventDefault();
			const now = performance.now();
			if (now - lastWheel.current < 180) return;
			lastWheel.current = now;
			const rect = el.getBoundingClientRect();
			zoomBy(e.deltaY < 0 ? 1 : -1, { x: e.clientX - rect.left, y: e.clientY - rect.top });
		};
		el.addEventListener('wheel', onWheel, { passive: false });
		return () => el.removeEventListener('wheel', onWheel);
	}, [interactive, zoomBy]);

	const onKeyDown = (e: React.KeyboardEvent) => {
		if (!interactive) return;
		const step = 80;
		switch (e.key) {
			case 'ArrowLeft':
				panBy(step, 0);
				break;
			case 'ArrowRight':
				panBy(-step, 0);
				break;
			case 'ArrowUp':
				panBy(0, step);
				break;
			case 'ArrowDown':
				panBy(0, -step);
				break;
			case '+':
			case '=':
				zoomBy(1);
				break;
			case '-':
			case '_':
				zoomBy(-1);
				break;
			default:
				return;
		}
		e.preventDefault();
	};

	const c = project(center.lat, center.lng, z);
	const mercatorScale = Math.cos((center.lat * Math.PI) / 180);
	const metersPerPixel = (156543.03392 * mercatorScale) / 2 ** z;

	return (
		<div
			ref={ref}
			dir="ltr"
			role={interactive ? 'application' : 'img'}
			aria-label={rest['aria-label'] ?? t('location.map')}
			tabIndex={interactive ? 0 : undefined}
			onKeyDown={onKeyDown}
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerEnd}
			onPointerCancel={onPointerEnd}
			className={cn(
				'relative isolate select-none overflow-hidden bg-muted',
				interactive && 'cursor-grab touch-none active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
				className,
			)}
		>
			{tiles.map((tile) => {
				const path = tilePath(tile.z, tile.x, tile.y);
				const url = urls[path];
				return url ? (
					<img
						key={`${tile.z}/${tile.x}/${tile.y}/${tile.left}`}
						src={url}
						alt=""
						draggable={false}
						width={TILE_SIZE}
						height={TILE_SIZE}
						className={cn('pointer-events-none absolute max-w-none', grey ? '[filter:grayscale(1)] dark:[filter:invert(1)_hue-rotate(180deg)_brightness(.9)_contrast(.9)_grayscale(1)]' : 'dark:[filter:invert(1)_hue-rotate(180deg)_brightness(.9)_contrast(.9)]')}
						style={{ left: tile.left, top: tile.top, width: TILE_SIZE, height: TILE_SIZE }}
					/>
				) : null;
			})}

			{markers.map((m, i) => {
				const p = project(m.lat, m.lng, z);
				const left = size.w / 2 + (p.x - c.x);
				const top = size.h / 2 + (p.y - c.y);
				if (left < -80 || top < -80 || left > size.w + 80 || top > size.h + 80) return null;
				if (m.kind === 'pin') {
					return (
						<IconMapPin
							key={i}
							size={32}
							strokeWidth={2}
							className="pointer-events-none absolute text-destructive drop-shadow"
							style={{ left, top, transform: 'translate(-50%, -92%)' }}
						/>
					);
				}
				const halo = m.accuracy ? Math.min(Math.max(m.accuracy / metersPerPixel, 10), 120) : 0;
				return (
					<span key={i} className="pointer-events-none absolute" style={{ left, top }}>
						{m.kind === 'dot' && halo > 0 && (
							<span
								className="absolute rounded-full bg-primary/20"
								style={{ width: halo * 2, height: halo * 2, left: -halo, top: -halo }}
							/>
						)}
						<span
							className={cn(
								'absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow',
								m.kind === 'dot' ? 'bg-primary' : 'bg-muted-foreground',
							)}
						/>
					</span>
				);
			})}

			{centerPin && (
				<IconMapPin
					size={36}
					strokeWidth={2}
					className="pointer-events-none absolute left-1/2 top-1/2 text-destructive drop-shadow"
					style={{ transform: 'translate(-50%, -92%)' }}
				/>
			)}

			{children}

			<span className="pointer-events-none absolute bottom-1 end-1 rounded bg-background/80 px-1.5 py-0.5 text-[10px] leading-none text-muted-foreground">
				{attribution}
			</span>
		</div>
	);
}
