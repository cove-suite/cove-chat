/** The decrypted body of a `location` message (docs/api-standard.md, "Location messages"). */
export interface LocationBody {
	v: 1;
	lat: number;
	lng: number;
	/** Accuracy radius in metres. */
	acc?: number;
	name?: string;
	address?: string;
	/** Present when the person shares their position live until this time (RFC 3339). */
	live?: { until: string };
}

/** The moving part of a live location, as listed by the server (`live_state`) or pushed as `location_live`. */
export interface LiveState {
	lat: number;
	lng: number;
	acc?: number;
	updated_at: string;
	/** Absent when the state came from a `location_live` event, which does not repeat the end time. */
	until?: string;
	ended: boolean;
}

/** Payload of the `location_live` event. */
export interface LocationLiveEvent {
	channel_id: string;
	message_id: string;
	lat: number;
	lng: number;
	acc?: number;
	updated_at: string;
	ended?: boolean;
}

/** A place found by search or named by a reverse lookup. */
export interface MapPlace {
	name: string;
	address: string;
	lat: number;
	lng: number;
}

/** Limits the server enforces. */
export const MAX_NAME = 200;
export const MAX_ADDRESS = 300;
export const MAX_ACCURACY_M = 100000;

/** Whether the numbers are a real position. */
export function validLatLng(lat: unknown, lng: unknown): boolean {
	return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/**
 * Reads a decrypted location body. Anything that is not a valid body (bad JSON, out of range) gives null, so a bubble
 * can show a plain "could not be shown" line instead of a broken map.
 */
export function parseLocationBody(text: string | undefined): LocationBody | null {
	if (!text) return null;
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return null;
	}
	if (typeof raw !== 'object' || raw === null) return null;
	const o = raw as Record<string, unknown>;
	if (!validLatLng(o.lat, o.lng)) return null;
	const body: LocationBody = { v: 1, lat: o.lat as number, lng: o.lng as number };
	if (typeof o.acc === 'number' && Number.isFinite(o.acc) && o.acc > 0 && o.acc <= MAX_ACCURACY_M) body.acc = o.acc;
	if (typeof o.name === 'string' && o.name) body.name = o.name;
	if (typeof o.address === 'string' && o.address) body.address = o.address;
	const live = o.live as { until?: unknown } | undefined;
	if (live && typeof live.until === 'string' && !Number.isNaN(Date.parse(live.until))) body.live = { until: live.until };
	return body;
}

/** Applies a `location_live` event to the previous state of a message. */
export function applyLiveEvent(prev: LiveState | undefined, e: LocationLiveEvent): LiveState {
	return {
		lat: e.lat,
		lng: e.lng,
		acc: e.acc,
		updated_at: e.updated_at,
		until: prev?.until,
		ended: !!e.ended || !!prev?.ended,
	};
}

/** Latitude and longitude to a short, readable string (5 decimals, about 1 m). */
export function formatCoords(lat: number, lng: number): string {
	return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

/** i18n key for a location error code from the server. */
export function locationErrorKey(code: string | undefined): string {
	switch (code) {
		case 'location_invalid':
			return 'location.errors.invalid';
		case 'federation_unsupported_type':
			return 'location.errors.federated';
		default:
			return 'location.errors.failed';
	}
}
