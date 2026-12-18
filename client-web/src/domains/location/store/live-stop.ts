/**
 * The socket manager must end live shares on sign-out, but the share store (geolocation watch, timers) is a lazy chunk
 * that only loads once someone shares. The store registers its stop function here when it loads; until then there is
 * nothing to stop.
 */
let stopAll: (() => void) | null = null;

export function registerLiveStop(fn: () => void): void {
	stopAll = fn;
}

export function stopLiveSharesIfLoaded(): void {
	stopAll?.();
}
