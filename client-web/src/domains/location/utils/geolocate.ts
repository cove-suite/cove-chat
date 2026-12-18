import { isWails } from '@/utils/wails';

/**
 * Whether this device can give a position. The Linux desktop app (WebKitGTK) refuses every geolocation request
 * because Wails has no permission handler there, so it counts as unavailable rather than showing a false "blocked".
 */
export function geolocationAvailable(): boolean {
	if (typeof navigator === 'undefined' || !navigator.geolocation) return false;
	if (isWails() && /Linux/i.test(navigator.userAgent) && !/Android/i.test(navigator.userAgent)) return false;
	return true;
}

/** One position fix. */
export interface Fix {
	lat: number;
	lng: number;
	/** Accuracy radius in metres. */
	acc?: number;
}

/** The last position the person used, kept so the map opens near them next time (never sent anywhere). */
const LAST_KEY = 'cove.location.last';

export function readLastCenter(): { lat: number; lng: number } | null {
	try {
		const raw = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null') as { lat?: unknown; lng?: unknown } | null;
		if (raw && typeof raw.lat === 'number' && typeof raw.lng === 'number') return { lat: raw.lat, lng: raw.lng };
	} catch {
		// Unreadable or no storage: open on the default view.
	}
	return null;
}

export function rememberCenter(c: { lat: number; lng: number }): void {
	try {
		localStorage.setItem(LAST_KEY, JSON.stringify({ lat: c.lat, lng: c.lng }));
	} catch {
		// Storage is full or blocked: nothing to do.
	}
}

/**
 * Asks the browser for the current position. Only call this from a tap: the browser shows its permission prompt
 * the first time. Rejects with the browser's error (code 1 denied, 2 unavailable, 3 timeout) or a code-0 error
 * when the device has no geolocation.
 */
export function getCurrentFix(timeoutMs = 15_000): Promise<Fix> {
	return new Promise((resolve, reject) => {
		if (typeof navigator === 'undefined' || !navigator.geolocation) {
			reject({ code: 0 });
			return;
		}
		navigator.geolocation.getCurrentPosition(
			(pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy }),
			(err) => reject(err),
			{ enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 10_000 },
		);
	});
}
