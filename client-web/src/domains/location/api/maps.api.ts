import { apiClient, apiGetBinary, request } from '@/api/client';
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

/** Downloads one map tile as bytes (through the authenticated client, so the session applies on desktop too). */
export function apiGetTile(path: string) {
	return apiGetBinary(path);
}
