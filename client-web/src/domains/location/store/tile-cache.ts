import { BASE_URL } from '@/api/client';
import { apiGetTile } from '../api/maps.api';
import { hasFreshTile, readStoredTile, tileKey, writeStoredTile } from './tile-persist';

const MAX_ENTRIES = 400;
/** Tiles fetched ahead of time run a few at a time, and only while nothing the person is looking at is loading. */
const PREFETCH_CONCURRENCY = 3;
/** Pause after each tile kept for offline, per worker: about 12 tiles per second at most. */
const KEEP_PAUSE_MS = 250;

const urls = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();
let visibleLoading = 0;

function remember(path: string, url: string) {
	urls.set(path, url);
	while (urls.size > MAX_ENTRIES) {
		const oldest = urls.keys().next().value as string;
		URL.revokeObjectURL(urls.get(oldest)!);
		urls.delete(oldest);
	}
}

/** The object URL of a tile already in memory, without loading anything (null when it is not there). */
export function peekTile(path: string): string | null {
	return urls.get(path) ?? null;
}

/** Whether a tile is in memory. */
export function hasTileInMemory(path: string): boolean {
	return urls.has(path);
}

function fetchTile(path: string): Promise<string | null> {
	const hit = urls.get(path);
	if (hit) {
		urls.delete(path);
		urls.set(path, hit);
		return Promise.resolve(hit);
	}
	const inFlight = pending.get(path);
	if (inFlight) return inFlight;
	const p = (async () => {
		const key = tileKey(BASE_URL, path);
		let stale: ArrayBuffer | null = null;
		try {
			try {
				const stored = await readStoredTile(key);
				if (stored?.fresh) {
					const url = URL.createObjectURL(new Blob([stored.bytes], { type: 'image/png' }));
					remember(path, url);
					return url;
				}
				stale = stored?.bytes ?? null;
			} catch {
				// The persistent cache is only a speed-up.
			}
			const { bytes, maxAge } = await apiGetTile(path);
			if (!bytes || bytes.byteLength === 0) throw new Error('empty tile');
			const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
			remember(path, url);
			void writeStoredTile(key, bytes, maxAge);
			return url;
		} catch {
			// The tile host or the network is out of reach: an expired copy is better than a hole.
			if (stale) {
				const url = URL.createObjectURL(new Blob([stale], { type: 'image/png' }));
				remember(path, url);
				return url;
			}
			return null;
		} finally {
			pending.delete(path);
		}
	})();
	pending.set(path, p);
	return p;
}

/**
 * Loads a tile as an object URL for a tile that is on screen. Tiles need the session, so an `<img src>` cannot fetch
 * them on its own; they come from memory, then the persistent cache (Cache API, capped and least-recently-used), then the
 * API (the server proxy keeps its own disk cache). Requests for the same tile share one download.
 *
 * @param path - API path of the tile.
 * @returns The object URL, or null when the tile could not be loaded.
 */
export function loadTile(path: string): Promise<string | null> {
	const hit = urls.get(path);
	if (hit) return fetchTile(path);
	visibleLoading++;
	return fetchTile(path).finally(() => {
		visibleLoading--;
		pump();
	});
}

interface QueuedJob {
	/** Does the work; skipped when [alive] says nobody needs it any more. */
	run: () => Promise<unknown>;
	alive: () => boolean;
	done: () => void;
}
const queue: QueuedJob[] = [];
let prefetchActive = 0;

function pump() {
	while (visibleLoading === 0 && prefetchActive < PREFETCH_CONCURRENCY && queue.length > 0) {
		const job = queue.shift()!;
		if (!job.alive()) {
			job.done();
			continue;
		}
		prefetchActive++;
		void job
			.run()
			.catch(() => null)
			.finally(() => {
				prefetchActive--;
				job.done();
				pump();
			});
	}
}

function enqueue(run: () => Promise<unknown>, alive: () => boolean): Promise<void> {
	return new Promise<void>((resolve) => {
		queue.push({ run, alive, done: resolve });
		pump();
	});
}

/**
 * Loads a tile ahead of time, quietly: it waits until the tiles on screen have loaded, runs a few at a time, and is
 * skipped when [alive] says the map that asked for it is gone. Resolves when the tile is in memory or skipped.
 */
export function prefetchTile(path: string, alive: () => boolean = () => true): Promise<void> {
	if (urls.has(path)) return Promise.resolve();
	return enqueue(() => fetchTile(path), alive);
}

/**
 * Stores a tile in the persistent cache only (not in memory): used to keep the tiles around a shared place for offline.
 * Resolves when the tile is stored, was already, or was skipped.
 */
export function keepTile(path: string, alive: () => boolean = () => true): Promise<void> {
	return enqueue(async () => {
		const key = tileKey(BASE_URL, path);
		if (await hasFreshTile(key).catch(() => false)) return;
		const { bytes, maxAge } = await apiGetTile(path);
		if (bytes && bytes.byteLength > 0) await writeStoredTile(key, bytes, maxAge);
		// Slow on purpose: keeping a whole area must never look like a flood to the server (or the tile host behind it).
		await new Promise((r) => setTimeout(r, KEEP_PAUSE_MS));
	}, alive);
}

/** Drops the tiles kept in memory (sign-out). */
export function clearTileMemory() {
	for (const url of urls.values()) URL.revokeObjectURL(url);
	urls.clear();
	queue.length = 0;
}
