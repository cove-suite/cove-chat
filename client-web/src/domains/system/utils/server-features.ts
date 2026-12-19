import type { QueryClient } from '@tanstack/react-query';

import { SERVER_VERSION_KEY } from '@/domains/system/api/use-server-capabilities';

/** Optional server features an admin can switch off; each maps to a capability name the server advertises. */
export type ServerFeature = 'whisper';

/**
 * Applies the capability list of a WebSocket `hello` event to the cached GET /api/version answer, so a feature an
 * admin just switched on or off shows or hides its UI in every open app without a reload. Ignored until the version
 * request has filled the cache (it then carries the same list) and for a payload without a list. Also updates the maps
 * credit line and offline-area settings the hello carries.
 *
 * @param queryClient - The app's React Query client (undefined before it is created).
 * @param payload - The `hello` event payload.
 */
export function applyHelloCapabilities(queryClient: QueryClient | undefined, payload: unknown): void {
	const caps = (payload as { capabilities?: unknown } | null)?.capabilities;
	if (!queryClient || !Array.isArray(caps)) return;
	const p = payload as Record<string, unknown>;
	const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
	const num = (v: unknown) => (typeof v === 'number' ? v : undefined);
	// The maps fields ride along (a changed credit line or offline-area setting); absent means maps are off.
	queryClient.setQueryData(SERVER_VERSION_KEY, (old: Record<string, unknown> | undefined) =>
		old
			? {
					...old,
					capabilities: caps.filter((c): c is string => typeof c === 'string'),
					maps_attribution: str(p.maps_attribution),
					maps_area_cache: p.maps_area_cache === true ? true : undefined,
					maps_area_radius_km: num(p.maps_area_radius_km),
					maps_area_max_zoom: num(p.maps_area_max_zoom),
					maps_cache_days: num(p.maps_cache_days),
				}
			: old,
	);
}
