import type { Message } from '@/types/api';
import { MAX_ACCURACY_M, MAX_ADDRESS, MAX_NAME, type LiveState, type LocationBody, validLatLng } from './location-core';

export * from './location-core';

/** The three lengths the picker offers for a live share. */
export const LIVE_DURATIONS = [15 * 60_000, 60 * 60_000, 8 * 60 * 60_000] as const;
export type LiveDuration = (typeof LIVE_DURATIONS)[number];

/** A live location sends at most every 10 s, and only after moving more than 15 m, or as a 60 s heartbeat. */
export const LIVE_MIN_INTERVAL_MS = 10_000;
export const LIVE_MIN_MOVE_M = 15;
export const LIVE_HEARTBEAT_MS = 60_000;

/** Tile size in pixels and the zoom range the map offers. */
export const TILE_SIZE = 256;
export const MIN_ZOOM = 2;
export const MAX_ZOOM = 18;

/**
 * Message bubbles and SOS cards load tiles one level lower than they used to (place 14, live 15) and draw them scaled up
 * to these display zooms: the street level still reads well, with more of the surroundings around the pin.
 */
export const PLACE_PREVIEW_ZOOM = 14.5;
export const LIVE_PREVIEW_ZOOM = 15.5;


/** Input for {@link buildLocationBody}. */
export interface LocationDraft {
	lat: number;
	lng: number;
	acc?: number;
	name?: string;
	address?: string;
	/** Live share length in milliseconds; absent for a plain location. */
	liveMs?: number;
}

/** Builds the JSON body to encrypt and send. Coordinates are rounded to 6 decimals (about 10 cm) and text is trimmed to the limits. */
export function buildLocationBody(draft: LocationDraft, now: Date = new Date()): string | null {
	if (!validLatLng(draft.lat, draft.lng)) return null;
	const body: LocationBody = { v: 1, lat: round6(draft.lat), lng: round6(draft.lng) };
	if (draft.acc && draft.acc > 0) body.acc = Math.min(Math.round(draft.acc), MAX_ACCURACY_M);
	const name = draft.name?.trim();
	if (name) body.name = [...name].slice(0, MAX_NAME).join('');
	const address = draft.address?.trim();
	if (address) body.address = [...address].slice(0, MAX_ADDRESS).join('');
	if (draft.liveMs) body.live = { until: new Date(now.getTime() + draft.liveMs).toISOString() };
	return JSON.stringify(body);
}

function round6(n: number): number {
	return Math.round(n * 1e6) / 1e6;
}

/** What a bubble shows for a live location right now. */
export type LiveView =
	| { kind: 'place' }
	| { kind: 'live'; lat: number; lng: number; acc?: number; updatedAt: Date; until: Date }
	| { kind: 'ended'; lat: number; lng: number; lastSeen: Date };

/**
 * Works out what to draw for a location message from its body and the latest known state: a plain place, a share still
 * running (moving position, time left) or one that ended (last known position and when).
 *
 * @param body - The decrypted body.
 * @param state - `live_state` from the server, or the latest `location_live` event; absent right after sending.
 * @param sentAt - When the message was sent (the first position's time).
 * @param now - The current time.
 */
export function liveView(body: LocationBody, state: LiveState | undefined, sentAt: string, now: Date): LiveView {
	if (!body.live) return { kind: 'place' };
	const until = new Date(state?.until || body.live.until);
	const lat = state?.lat ?? body.lat;
	const lng = state?.lng ?? body.lng;
	const updatedAt = new Date(state?.updated_at ?? sentAt);
	if (state?.ended || now.getTime() >= until.getTime()) {
		return { kind: 'ended', lat, lng, lastSeen: updatedAt };
	}
	return { kind: 'live', lat, lng, acc: state?.acc ?? body.acc, updatedAt, until };
}


/** Whole minutes left until `until` (never negative). */
export function minutesLeft(until: Date, now: Date): number {
	return Math.max(0, Math.ceil((until.getTime() - now.getTime()) / 60_000));
}

/** Seconds since `at`, never negative. */
export function secondsAgo(at: Date, now: Date): number {
	return Math.max(0, Math.floor((now.getTime() - at.getTime()) / 1000));
}

/** Great-circle distance in metres. */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
	const R = 6371008.8;
	const rad = Math.PI / 180;
	const dLat = (b.lat - a.lat) * rad;
	const dLng = (b.lng - a.lng) * rad;
	const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
	return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The throttle state of one live share. */
export interface ThrottleState {
	lastAt: number;
	lastLat: number;
	lastLng: number;
}

/**
 * Whether a new reading should be sent: never within 10 s of the last one; after that when the person moved more than
 * 15 m, or when 60 s passed without any send (a heartbeat, so others see the share is alive).
 */
export function shouldSend(last: ThrottleState | undefined, reading: { lat: number; lng: number }, nowMs: number): boolean {
	if (!last) return true;
	const elapsed = nowMs - last.lastAt;
	if (elapsed < LIVE_MIN_INTERVAL_MS) return false;
	if (elapsed >= LIVE_HEARTBEAT_MS) return true;
	return distanceMeters({ lat: last.lastLat, lng: last.lastLng }, reading) > LIVE_MIN_MOVE_M;
}

// ── Tile maths (Web Mercator, 256 px tiles) ─────────────────────────────

/** A point in "world pixels" at a zoom: the whole world is `256 * 2^zoom` wide. */
export function project(lat: number, lng: number, zoom: number): { x: number; y: number } {
	const scale = TILE_SIZE * 2 ** zoom;
	const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
	const sin = Math.sin((clamped * Math.PI) / 180);
	return {
		x: ((lng + 180) / 360) * scale,
		y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
	};
}

/** The inverse of {@link project}. */
export function unproject(x: number, y: number, zoom: number): { lat: number; lng: number } {
	const scale = TILE_SIZE * 2 ** zoom;
	const lng = (x / scale) * 360 - 180;
	const n = Math.PI - (2 * Math.PI * y) / scale;
	const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
	return { lat, lng: ((((lng + 180) % 360) + 360) % 360) - 180 };
}

/** One tile to draw and where, relative to the map's top-left corner. */
export interface TilePlacement {
	z: number;
	x: number;
	y: number;
	left: number;
	top: number;
	/** Drawn size in pixels: 256 at a whole zoom, larger when the map is drawn at a fractional zoom. */
	size: number;
}

/** The tile level that serves a display zoom: tiles of `floor(zoom)` drawn scaled up by `2^(zoom - floor(zoom))`. */
export function tileLevel(zoom: number): number {
	return Math.max(0, Math.floor(zoom + 1e-9));
}

/**
 * The tiles that cover a viewport centred on a position, optionally with extra rings of tiles around it. The display
 * zoom may be fractional: the tiles of `floor(zoom)` are drawn at `256 * 2^(zoom - floor(zoom))` pixels (14.5 draws the
 * tiles of level 14 at about 362 px, so more of the street level shows than at 15 and it still reads well). Tile x
 * wraps around the date line; tiles above or below the world are left out.
 *
 * @param centre - Map centre.
 * @param zoom - Display zoom, whole or fractional.
 * @param width - Viewport width in pixels.
 * @param height - Viewport height in pixels.
 * @param ring - How many extra tiles to include around the viewport on every side (0 = only what is visible).
 */
export function tilePlacements(centre: { lat: number; lng: number }, zoom: number, width: number, height: number, ring = 0): TilePlacement[] {
	const z = tileLevel(zoom);
	const size = TILE_SIZE * 2 ** (zoom - z);
	const c = project(centre.lat, centre.lng, zoom);
	const originX = c.x - width / 2;
	const originY = c.y - height / 2;
	const n = 2 ** z;
	const x0 = Math.floor(originX / size) - ring;
	const x1 = Math.floor((originX + width - 1) / size) + ring;
	const y0 = Math.floor(originY / size) - ring;
	const y1 = Math.floor((originY + height - 1) / size) + ring;
	const out: TilePlacement[] = [];
	const seen = new Set<number>();
	for (let ty = y0; ty <= y1; ty++) {
		if (ty < 0 || ty >= n) continue;
		for (let tx = x0; tx <= x1; tx++) {
			const x = ((tx % n) + n) % n;
			// A world narrower than the viewport repeats; each tile is listed once (the first place it is drawn).
			const id = ty * n + x;
			const left = Math.round(tx * size - originX);
			const top = Math.round(ty * size - originY);
			if (n <= x1 - x0 && seen.has(id)) continue;
			seen.add(id);
			out.push({ z, x, y: ty, left, top, size: Math.round((tx + 1) * size - originX) - left });
		}
	}
	return out;
}

/** The tiles that cover a viewport at a whole zoom (the picker); see {@link tilePlacements}. */
export function visibleTiles(centre: { lat: number; lng: number }, zoom: number, width: number, height: number): TilePlacement[] {
	return tilePlacements(centre, zoom, width, height, 0);
}

/** The most tiles one map prefetches around itself (the server allows 60 per second per person, with a burst of 120). */
export const MAX_PREFETCH_TILES = 40;

/** A tile to load ahead of time. */
export interface TileRef {
	z: number;
	x: number;
	y: number;
}

/**
 * The tiles to fetch quietly after the visible ones: first what a one-step zoom-out shows (the same viewport one level
 * up), then one ring of neighbours around the visible area at this level, then the same viewport two levels up. A tile
 * that is already visible or listed is left out, and the list never passes {@link MAX_PREFETCH_TILES}.
 */
export function prefetchTiles(centre: { lat: number; lng: number }, zoom: number, width: number, height: number, minZoom = MIN_ZOOM): TileRef[] {
	const visible = tilePlacements(centre, zoom, width, height, 0);
	const taken = new Set(visible.map((t) => `${t.z}/${t.x}/${t.y}`));
	const out: TileRef[] = [];
	const add = (list: TilePlacement[]) => {
		for (const t of list) {
			const key = `${t.z}/${t.x}/${t.y}`;
			if (taken.has(key) || out.length >= MAX_PREFETCH_TILES) continue;
			taken.add(key);
			out.push({ z: t.z, x: t.x, y: t.y });
		}
	};
	if (zoom - 1 >= minZoom) add(tilePlacements(centre, zoom - 1, width, height, 0));
	add(tilePlacements(centre, zoom, width, height, 1));
	if (zoom - 2 >= minZoom) add(tilePlacements(centre, zoom - 2, width, height, 0));
	return out;
}

/** An already loaded tile of a lower zoom standing in for one that is still loading, and where to draw it. */
export interface ParentPlacement {
	z: number;
	x: number;
	y: number;
	/** Position and size of the whole parent tile relative to the map; it is clipped to the child's square. */
	left: number;
	top: number;
	size: number;
}

/**
 * Picks the nearest lower-zoom tile (up to `maxUp` levels) that [has] says is available, and works out how to draw it
 * so the part covering [tile] lines up with the square the real tile will fill. Null when no parent is loaded.
 */
export function parentFallback(tile: TilePlacement, has: (path: string) => boolean, maxUp = 3): ParentPlacement | null {
	for (let k = 1; k <= maxUp && tile.z - k >= 0; k++) {
		const z = tile.z - k;
		const x = tile.x >> k;
		const y = tile.y >> k;
		if (!has(tilePath(z, x, y))) continue;
		const scale = 2 ** k;
		const size = tile.size * scale;
		return {
			z,
			x,
			y,
			size,
			left: tile.left - (tile.x - x * scale) * tile.size,
			top: tile.top - (tile.y - y * scale) * tile.size,
		};
	}
	return null;
}

/** API path of one tile. */
export function tilePath(z: number, x: number, y: number): string {
	return `/api/maps/tiles/${z}/${x}/${y}.png`;
}


/**
 * The address of a looked-up place without the name it starts with, cut to its first two parts: a reverse lookup returns
 * "Galata Tower, Bereketzade, Beyoglu, Istanbul, Turkey" for the place "Galata Tower", and the name is shown on its own.
 */
export function shortAddress(name: string | undefined, address: string | undefined): string {
	let rest = (address ?? '').trim();
	const n = (name ?? '').trim();
	if (n && rest.toLowerCase().startsWith(n.toLowerCase())) rest = rest.slice(n.length).replace(/^[\s,;:·-]+/, '');
	return rest
		.split(',')
		.map((p) => p.trim())
		.filter(Boolean)
		.slice(0, 2)
		.join(', ');
}

/** Links that open a position in another map app. */
export function mapLinks(lat: number, lng: number, name?: string): { osm: string; google: string; apple: string } {
	const ll = `${lat.toFixed(6)},${lng.toFixed(6)}`;
	const q = name ? `&q=${encodeURIComponent(name)}` : '';
	return {
		osm: `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lng.toFixed(6)}#map=17/${lat.toFixed(6)}/${lng.toFixed(6)}`,
		google: `https://www.google.com/maps/search/?api=1&query=${ll}`,
		apple: `https://maps.apple.com/?ll=${ll}${q}`,
	};
}

/** The message's location state as kept on the cached message. */
export function liveStateOf(msg: Pick<Message, 'live_state'>): LiveState | undefined {
	return msg.live_state;
}


/** What a geolocation failure should say. */
export function geoErrorKey(err: { code?: number } | null | undefined): string {
	switch (err?.code) {
		case 1:
			return 'location.errors.denied';
		case 2:
			return 'location.errors.unavailable';
		case 3:
			return 'location.errors.timeout';
		default:
			return 'location.errors.unsupported';
	}
}
