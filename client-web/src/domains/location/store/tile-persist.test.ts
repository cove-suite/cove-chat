import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeCache {
	store = new Map<string, { body: ArrayBuffer | string; headers: Headers }>();
	async match(key: string) {
		const hit = this.store.get(key);
		if (!hit) return undefined;
		return new Response(typeof hit.body === 'string' ? hit.body : hit.body.slice(0), { headers: hit.headers });
	}
	async put(key: string, res: Response) {
		const isJson = key.endsWith('_index');
		this.store.set(key, { body: isJson ? await res.text() : await res.arrayBuffer(), headers: res.headers });
	}
	async delete(key: string) {
		return this.store.delete(key);
	}
}

const bytes = (n: number) => new Uint8Array(n).fill(7).buffer;

describe('persistent tile cache', () => {
	let fake: FakeCache;
	beforeEach(() => {
		vi.resetModules();
		fake = new FakeCache();
		vi.stubGlobal('caches', { open: async () => fake, delete: async () => true });
	});
	afterEach(() => vi.unstubAllGlobals());

	it('stores a tile and reads it back as fresh, then as stale after its max age', async () => {
		const p = await import('./tile-persist');
		const key = p.tileKey('https://chat.example.org', '/api/maps/tiles/14/1/2.png');
		await p.writeStoredTile(key, bytes(10), 60, 1_000);
		const fresh = await p.readStoredTile(key, 1_000 + 30_000);
		expect(fresh?.fresh).toBe(true);
		expect(fresh?.bytes.byteLength).toBe(10);
		const stale = await p.readStoredTile(key, 1_000 + 90_000);
		expect(stale?.fresh).toBe(false);
		expect(await p.hasFreshTile(key, 1_000 + 90_000)).toBe(false);
		expect(await p.readStoredTile(p.tileKey('https://other.example.org', '/api/maps/tiles/14/1/2.png'))).toBeNull();
	});

	it('keeps tiles of different servers apart', async () => {
		const p = await import('./tile-persist');
		expect(p.tileKey('https://a.example', '/t/1')).not.toBe(p.tileKey('https://b.example', '/t/1'));
	});

	it('evicts the least recently used tiles when over the size the person chose', async () => {
		const prefs = await import('./map-prefs');
		const p = await import('./tile-persist');
		prefs.useMapPrefs.setState({ cacheMB: 50 });
		const tile = 20 * 1024 * 1024; // three of these exceed 50 MB
		await p.writeStoredTile('k1', bytes(tile), 3600, 1);
		await p.writeStoredTile('k2', bytes(tile), 3600, 2);
		await p.readStoredTile('k1', 3); // k1 is now newer than k2
		await p.writeStoredTile('k3', bytes(tile), 3600, 4);
		expect(await p.readStoredTile('k2', 5)).toBeNull();
		expect(await p.readStoredTile('k1', 5)).not.toBeNull();
		expect(await p.readStoredTile('k3', 5)).not.toBeNull();
		const usage = await p.tileCacheUsage();
		expect(usage.count).toBe(2);
		expect(usage.bytes).toBe(2 * tile);
	});

	it('clears everything', async () => {
		const p = await import('./tile-persist');
		await p.writeStoredTile('k1', bytes(10), 3600);
		await p.clearStoredTiles();
		expect((await p.tileCacheUsage()).count).toBe(0);
	});

	it('works without the Cache API (the network is used)', async () => {
		vi.stubGlobal('caches', undefined);
		const p = await import('./tile-persist');
		await p.writeStoredTile('k', bytes(10), 60);
		expect(await p.readStoredTile('k')).toBeNull();
		expect((await p.tileCacheUsage()).count).toBe(0);
	});
});
