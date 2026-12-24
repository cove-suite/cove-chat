import { db } from './db';
import { whisperDb } from './whisperDb';
import { resetCacheKey } from './cacheCrypto';
import { albums } from '@/domains/albums/lazy';
import { logger } from '@/utils/logger';

/** Empties the persistent map tile cache and the tiles in memory (loaded on demand: the map code is a lazy chunk). */
async function clearMapTiles(): Promise<void> {
	const [persist, memory, areas] = await Promise.all([
		import('@/domains/location/store/tile-persist'),
		import('@/domains/location/store/tile-cache'),
		import('@/domains/location/store/offline-areas'),
	]);
	memory.clearTileMemory();
	areas.resetNotedAreas();
	await persist.clearStoredTiles();
}

/**
 * Deletes everything this device cached for the signed-in account: decrypted messages and files, whisper
 * sessions and the map tiles it kept. Called on sign-out and when the server ends the session, so the next person (or process) to look at
 * this profile finds nothing. Failures are logged, never thrown, so sign-out always completes.
 */
export async function wipeLocalData(): Promise<void> {
	// First, so that an upload that ends from here on writes nothing back.
	albums()?.reset();
	resetCacheKey();
	await Promise.all([
		db.clearCategory('all').catch((err: unknown) => logger.warn('wipe: could not clear message cache', { err })),
		clearMapTiles().catch((err: unknown) => logger.warn('wipe: could not clear map tiles', { err })),
		whisperDb.clearAllWhisperData().catch((err: unknown) => logger.warn('wipe: could not clear whisper data', { err })),
	]);
}
