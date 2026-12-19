import { TileIndex } from './tile-lru';
import { useMapPrefs } from './map-prefs';

const CACHE_NAME = 'cove-map-tiles-v1';
const ORIGIN = 'https://cove-map-tiles.invalid/';
const INDEX_URL = `${ORIGIN}_index`;
const SAVE_DELAY_MS = 1500;

/** A stored tile and whether it is still inside the max age the server gave it. */
export interface StoredTile {
	bytes: ArrayBuffer;
	fresh: boolean;
}

let cachePromise: Promise<Cache | null> | null = null;
let indexPromise: Promise<TileIndex> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function openCache(): Promise<Cache | null> {
	if (typeof caches === 'undefined') return Promise.resolve(null);
	cachePromise ??= caches.open(CACHE_NAME).catch(() => null);
	return cachePromise;
}

async function loadIndex(): Promise<TileIndex> {
	indexPromise ??= (async () => {
		const cache = await openCache();
		if (!cache) return new TileIndex();
		try {
			const res = await cache.match(INDEX_URL);
			return TileIndex.from(res ? await res.json() : null);
		} catch {
			return new TileIndex();
		}
	})();
	return indexPromise;
}

function scheduleSave(index: TileIndex) {
	if (saveTimer) return;
	saveTimer = setTimeout(() => {
		saveTimer = null;
		void openCache().then((cache) => cache?.put(INDEX_URL, new Response(JSON.stringify(index))).catch(() => undefined));
	}, SAVE_DELAY_MS);
}

/** The key of a tile on a server: the server's address and the tile's API path. */
export function tileKey(serverUrl: string, path: string): string {
	return `${ORIGIN}${encodeURIComponent(serverUrl || 'local')}${path}`;
}

/** Reads a tile from the persistent cache, marking it used. A tile past its max age comes back with `fresh` false. */
export async function readStoredTile(key: string, now = Date.now()): Promise<StoredTile | null> {
	const [cache, index] = await Promise.all([openCache(), loadIndex()]);
	if (!cache || !index.get(key)) return null;
	try {
		const res = await cache.match(key);
		if (!res) {
			index.remove(key);
			return null;
		}
		const fresh = index.isFresh(key, now);
		index.touch(key, now);
		scheduleSave(index);
		return { bytes: await res.arrayBuffer(), fresh };
	} catch {
		return null;
	}
}

/** Whether a fresh copy of the tile is stored (nothing is read or marked used). */
export async function hasFreshTile(key: string, now = Date.now()): Promise<boolean> {
	const [cache, index] = await Promise.all([openCache(), loadIndex()]);
	return !!cache && index.isFresh(key, now);
}

/** Stores a tile, then removes the least recently used ones while the cache is over the size the person chose. */
export async function writeStoredTile(key: string, bytes: ArrayBuffer, maxAgeSec: number, now = Date.now()): Promise<void> {
	const [cache, index] = await Promise.all([openCache(), loadIndex()]);
	if (!cache) return;
	try {
		await cache.put(key, new Response(bytes.slice(0), { headers: { 'content-type': 'image/png' } }));
		index.put(key, { size: bytes.byteLength, used: now, saved: now, maxAge: maxAgeSec });
		const cap = useMapPrefs.getState().cacheMB * 1024 * 1024;
		for (const old of index.evict(cap, key)) await cache.delete(old);
		scheduleSave(index);
	} catch {
		// Storage full or blocked: maps still work from the network.
	}
}

/** How much the persistent tile cache holds. */
export async function tileCacheUsage(): Promise<{ bytes: number; count: number }> {
	const index = await loadIndex();
	return { bytes: index.total, count: index.count };
}

/** Removes every stored tile (sign-out, server removal, the Clear button). */
export async function clearStoredTiles(): Promise<void> {
	if (saveTimer) {
		clearTimeout(saveTimer);
		saveTimer = null;
	}
	const index = await loadIndex();
	index.clear();
	if (typeof caches === 'undefined') return;
	try {
		await caches.delete(CACHE_NAME);
	} catch {
		// Nothing to clear.
	}
	cachePromise = null;
}
