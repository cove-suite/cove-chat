import { apiClient, request } from '@/api/client';
import type { MapPlace } from '../utils/location';

/** Searches places by name or address, biased to the map's centre (rounded by the server before it goes upstream). */
export function apiSearchPlaces(q: string, near?: { lat: number; lng: number }, signal?: AbortSignal) {
	return request<MapPlace[]>(
		apiClient.get('/api/maps/search', { params: { q, ...(near ? { lat: near.lat, lng: near.lng } : {}) }, signal }),
	);
}

/** Names the place at a position. */
export function apiReversePlace(lat: number, lng: number, signal?: AbortSignal) {
	return request<{ name: string; address: string }>(apiClient.get('/api/maps/reverse', { params: { lat, lng }, signal }));
}

/** How long a tile stays valid when the server does not say (the server's `cache_days` default). */
export const DEFAULT_TILE_MAX_AGE_SEC = 7 * 86400;

/** A downloaded tile and the seconds the server says it stays valid. */
export interface TileResponse {
	bytes: ArrayBuffer;
	maxAge: number;
}

/** Reads `max-age` out of a Cache-Control header. */
export function parseMaxAge(header: unknown): number {
	const m = /max-age=(\d+)/i.exec(typeof header === 'string' ? header : '');
	return m ? Number(m[1]) : DEFAULT_TILE_MAX_AGE_SEC;
}

/** Downloads one map tile as bytes (through the authenticated client, so the session applies on desktop too). */
export async function apiGetTile(path: string): Promise<TileResponse> {
	const res = await apiClient.get<ArrayBuffer>(path, { responseType: 'arraybuffer' });
	return { bytes: res.data, maxAge: parseMaxAge(res.headers?.['cache-control']) };
}

/** Tells the server about a place or SOS this device saw, so it can keep the surroundings cached (only when it allows it). */
export async function apiNoteArea(lat: number, lng: number): Promise<void> {
	await apiClient.post('/api/maps/area', { lat, lng });
}
