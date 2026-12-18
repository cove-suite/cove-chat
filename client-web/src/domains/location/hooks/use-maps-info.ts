import { useQuery } from '@tanstack/react-query';

import { apiGetVersion } from '@/api/client';
import { SERVER_VERSION_KEY, useServerCapabilities } from '@/domains/system/api/use-server-capabilities';
import { otherServers } from '@/domains/federation/utils/federation';
import type { Channel } from '@/types/api';

/** Shown when the server does not say what to credit. */
export const DEFAULT_ATTRIBUTION = '© OpenStreetMap';

/** What the map UI needs from the server: whether maps work, and the credit line to draw. */
export function useMapsInfo(): { mapsEnabled: boolean; locationSupported: boolean; attribution: string } {
	const { supports } = useServerCapabilities();
	const q = useQuery({ queryKey: SERVER_VERSION_KEY, queryFn: apiGetVersion, retry: false, staleTime: 5 * 60_000 });
	return {
		mapsEnabled: supports('maps'),
		locationSupported: supports('location'),
		attribution: q.data?.maps_attribution || DEFAULT_ATTRIBUTION,
	};
}

/** Whether people can send a location in this chat: the server knows the type, and the chat is not shared with another server. */
export function canSendLocation(locationSupported: boolean, channel: Channel): boolean {
	return locationSupported && otherServers(channel).length === 0;
}
