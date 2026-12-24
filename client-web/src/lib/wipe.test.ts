import { expect, it, vi } from 'vitest';

import { wipeLocalData } from './wipe';

const calls = vi.hoisted(() => [] as string[]);
vi.mock('@/domains/albums/lazy', () => ({ albums: () => ({ reset: () => calls.push('outbox') }) }));
vi.mock('./db', () => ({ db: { clearCategory: async () => void calls.push('db') } }));
vi.mock('./whisperDb', () => ({ whisperDb: { clearAllWhisperData: async () => {} } }));
vi.mock('./cacheCrypto', () => ({ resetCacheKey: () => calls.push('key') }));
vi.mock('@/domains/location/store/tile-persist', () => ({ clearStoredTiles: async () => {} }));
vi.mock('@/domains/location/store/tile-cache', () => ({ clearTileMemory: () => {} }));
vi.mock('@/domains/location/store/offline-areas', () => ({ resetNotedAreas: () => {} }));

it('empties the outbox before the local data goes', async () => {
	await wipeLocalData();
	expect(calls).toEqual(['outbox', 'key', 'db']);
});
