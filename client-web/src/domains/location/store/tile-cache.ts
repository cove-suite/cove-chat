import { apiGetTile } from '../api/maps.api';

const MAX_ENTRIES = 200;
const urls = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();

/**
 * Loads a tile as an object URL. Tiles need the session, so an `<img src>` cannot fetch them on its own; they are
 * downloaded through the API client and kept in memory (the server proxy keeps the disk cache). The oldest entries
 * are released when the cache is full.
 *
 * @param path - API path of the tile.
 * @returns The object URL, or null when the tile could not be loaded.
 */
export function loadTile(path: string): Promise<string | null> {
	const hit = urls.get(path);
	if (hit) {
		urls.delete(path);
		urls.set(path, hit);
		return Promise.resolve(hit);
	}
	const inFlight = pending.get(path);
	if (inFlight) return inFlight;
	const p = (async () => {
		try {
			const bytes = await apiGetTile(path);
			if (!bytes || bytes.byteLength === 0) return null;
			const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
			urls.set(path, url);
			while (urls.size > MAX_ENTRIES) {
				const oldest = urls.keys().next().value as string;
				URL.revokeObjectURL(urls.get(oldest)!);
				urls.delete(oldest);
			}
			return url;
		} catch {
			return null;
		} finally {
			pending.delete(path);
		}
	})();
	pending.set(path, p);
	return p;
}
