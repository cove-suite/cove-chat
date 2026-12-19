import { apiNoteArea } from '../api/maps.api';
import { tilePath, type TileRef } from '../utils/location';
import { keepTile } from './tile-cache';
import { useMapPrefs } from './map-prefs';

/** The zooms an offline area starts at, and the most tiles one area keeps (the same bounds the server uses). */
export const AREA_MIN_ZOOM = 10;
export const MAX_AREA_TILES = 2000;

/** What the server says about its warmed areas (from `GET /api/version`). */
export interface AreaInfo {
	areaCache: boolean;
	radiusKm: number;
	maxZoom: number;
}

function tileOf(lat: number, lng: number, z: number): { x: number; y: number } {
	const n = 2 ** z;
	const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
	const sin = Math.sin((clamped * Math.PI) / 180);
	return {
		x: Math.floor(((lng + 180) / 360) * n),
		y: Math.max(0, Math.min(n - 1, Math.floor((0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * n))),
	};
}

/**
 * The tiles that cover the square around a position, for every zoom from [minZ] to [maxZ], lowest zoom first, at most
 * [cap]. The same rule the server uses to warm its cache, so both keep the same area.
 */
export function areaTiles(lat: number, lng: number, radiusKm: number, minZ: number, maxZ: number, cap = MAX_AREA_TILES): TileRef[] {
	if (!Number.isFinite(lat) || !Number.isFinite(lng) || radiusKm <= 0 || minZ > maxZ) return [];
	const la = Math.max(-85.0511, Math.min(85.0511, lat));
	const dLat = radiusKm / 111.32;
	const dLng = radiusKm / (111.32 * Math.max(0.05, Math.cos((la * Math.PI) / 180)));
	const out: TileRef[] = [];
	for (let z = minZ; z <= maxZ; z++) {
		const n = 2 ** z;
		const a = tileOf(la - dLat, lng - dLng, z);
		const b = tileOf(la + dLat, lng + dLng, z);
		for (let y = b.y; y <= a.y; y++) {
			for (let x = a.x; x <= b.x; x++) {
				if (out.length >= cap) return out;
				out.push({ z, x: ((x % n) + n) % n, y });
			}
		}
	}
	return out;
}

const noted = new Set<string>();
const kept = new Set<string>();

/**
 * Called when a map of a shared place or SOS comes on screen. With the server's `area_cache` on it tells the server about
 * the place (so it warms its own cache) and, when "Keep maps for offline" is on, keeps the area's tiles on this device
 * too. Each area is handled once per session. With the server's setting off nothing happens: the radius and zoom range
 * are the server's, and warming whole areas is something only a server with its own tile host allows.
 */
export function noteSharedArea(lat: number, lng: number, info: AreaInfo): void {
	if (!info.areaCache || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
	const c = tileOf(lat, lng, 12);
	const key = `${c.x}/${c.y}/${info.radiusKm}/${info.maxZoom}`;
	if (!noted.has(key)) {
		noted.add(key);
		void apiNoteArea(lat, lng).catch(() => undefined);
	}
	if (!useMapPrefs.getState().offline || kept.has(key)) return;
	kept.add(key);
	for (const t of areaTiles(lat, lng, info.radiusKm, AREA_MIN_ZOOM, info.maxZoom)) {
		void keepTile(tilePath(t.z, t.x, t.y), () => useMapPrefs.getState().offline);
	}
}

/** Forgets which areas were handled (sign-out). */
export function resetNotedAreas() {
	noted.clear();
	kept.clear();
}
