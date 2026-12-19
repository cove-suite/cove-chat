import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiGetTile = vi.fn();
vi.mock('../api/maps.api', () => ({ apiGetTile: (...a: unknown[]) => apiGetTile(...a) }));
vi.mock('@/api/client', () => ({ BASE_URL: 'https://chat.example.org' }));
const store = new Map<string, ArrayBuffer>();
vi.mock('./tile-persist', () => ({
	tileKey: (s: string, p: string) => `${s}${p}`,
	readStoredTile: async (k: string) => (store.has(k) ? { bytes: store.get(k)!, fresh: true } : null),
	hasFreshTile: async (k: string) => store.has(k),
	writeStoredTile: async (k: string, b: ArrayBuffer) => void store.set(k, b),
}));

describe('tile cache', () => {
	beforeEach(() => {
		vi.resetModules();
		store.clear();
		apiGetTile.mockReset();
		let n = 0;
		URL.createObjectURL = vi.fn(() => `blob:t${n++}`);
		URL.revokeObjectURL = vi.fn();
	});

	it('downloads once, keeps the tile in memory and in the persistent store', async () => {
		apiGetTile.mockResolvedValue({ bytes: new ArrayBuffer(8), maxAge: 60 });
		const c = await import('./tile-cache');
		const url = await c.loadTile('/api/maps/tiles/14/1/2.png');
		expect(url).toMatch(/^blob:/);
		expect(c.peekTile('/api/maps/tiles/14/1/2.png')).toBe(url);
		expect(await c.loadTile('/api/maps/tiles/14/1/2.png')).toBe(url);
		expect(apiGetTile).toHaveBeenCalledTimes(1);
		await Promise.resolve();
		expect(store.has('https://chat.example.org/api/maps/tiles/14/1/2.png')).toBe(true);
	});

	it('shares one download between simultaneous requests', async () => {
		apiGetTile.mockResolvedValue({ bytes: new ArrayBuffer(8), maxAge: 60 });
		const c = await import('./tile-cache');
		const [a, b] = await Promise.all([c.loadTile('/t/1'), c.loadTile('/t/1')]);
		expect(a).toBe(b);
		expect(apiGetTile).toHaveBeenCalledTimes(1);
	});

	it('answers from the persistent store without the network after a restart', async () => {
		store.set('https://chat.example.org/t/9', new ArrayBuffer(4));
		const c = await import('./tile-cache');
		expect(await c.loadTile('/t/9')).toMatch(/^blob:/);
		expect(apiGetTile).not.toHaveBeenCalled();
	});

	it('is null when the network fails and nothing is stored', async () => {
		apiGetTile.mockRejectedValue(new Error('down'));
		const c = await import('./tile-cache');
		expect(await c.loadTile('/t/2')).toBeNull();
	});

	it('prefetch waits for visible loads, skips tiles of a map that went away, and fills memory', async () => {
		apiGetTile.mockResolvedValue({ bytes: new ArrayBuffer(8), maxAge: 60 });
		const c = await import('./tile-cache');
		await c.prefetchTile('/t/3');
		expect(c.peekTile('/t/3')).not.toBeNull();
		await c.prefetchTile('/t/4', () => false);
		expect(c.peekTile('/t/4')).toBeNull();
	});

	it('keeps an area tile on disk only', async () => {
		apiGetTile.mockResolvedValue({ bytes: new ArrayBuffer(8), maxAge: 60 });
		vi.useFakeTimers();
		const c = await import('./tile-cache');
		const p = c.keepTile('/t/5');
		await vi.advanceTimersByTimeAsync(400);
		await p;
		vi.useRealTimers();
		expect(store.has('https://chat.example.org/t/5')).toBe(true);
		expect(c.peekTile('/t/5')).toBeNull();
	});
});
