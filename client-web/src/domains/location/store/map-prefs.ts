import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** The sizes the tile cache can be capped at (MB), shown in Settings > Data & Storage. */
export const MAP_CACHE_SIZES_MB = [50, 100, 250] as const;
export type MapCacheSizeMB = (typeof MAP_CACHE_SIZES_MB)[number];

/** Per-device map preferences. */
interface MapPrefsState {
	/** "Keep maps for offline": keep the tiles around the shared places this device has seen. Off by default. */
	offline: boolean;
	/** Cap of the tile cache in MB. */
	cacheMB: MapCacheSizeMB;
	setOffline: (offline: boolean) => void;
	setCacheMB: (mb: MapCacheSizeMB) => void;
}

export const useMapPrefs = create<MapPrefsState>()(
	persist(
		(set) => ({
			offline: false,
			cacheMB: 50,
			setOffline: (offline) => set({ offline }),
			setCacheMB: (cacheMB) => set({ cacheMB }),
		}),
		{ name: 'cove_map_prefs' },
	),
);
