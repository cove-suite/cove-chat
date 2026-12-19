import { describe, expect, it } from 'vitest';

import { TileIndex } from './tile-lru';

const meta = (size: number, used: number, saved = used, maxAge = 3600) => ({ size, used, saved, maxAge });

describe('TileIndex', () => {
	it('tracks the total size and replaces an entry in place', () => {
		const idx = new TileIndex();
		idx.put('a', meta(100, 1));
		idx.put('b', meta(50, 2));
		expect(idx.total).toBe(150);
		idx.put('a', meta(30, 3));
		expect(idx.total).toBe(80);
		expect(idx.count).toBe(2);
		idx.remove('b');
		expect(idx.total).toBe(30);
	});

	it('evicts the least recently used tiles first until the total fits the cap', () => {
		const idx = new TileIndex();
		idx.put('old', meta(40, 1));
		idx.put('mid', meta(40, 2));
		idx.put('new', meta(40, 3));
		idx.touch('old', 10); // reading a tile makes it the newest
		expect(idx.evict(100)).toEqual(['mid']);
		expect(idx.total).toBe(80);
		expect(idx.evict(50)).toEqual(['new']);
		expect(idx.total).toBe(40);
		expect(idx.evict(0)).toEqual(['old']);
	});

	it('never evicts the tile just written', () => {
		const idx = new TileIndex();
		idx.put('a', meta(60, 1));
		idx.put('b', meta(60, 2));
		expect(idx.evict(10, 'b')).toEqual(['a']);
		expect(idx.get('b')).toBeDefined();
	});

	it('does nothing under the cap', () => {
		const idx = new TileIndex();
		idx.put('a', meta(10, 1));
		expect(idx.evict(10)).toEqual([]);
	});

	it('knows when a tile is fresh', () => {
		const idx = new TileIndex();
		idx.put('a', { size: 1, used: 0, saved: 1000, maxAge: 60 });
		expect(idx.isFresh('a', 1000 + 59_000)).toBe(true);
		expect(idx.isFresh('a', 1000 + 61_000)).toBe(false);
		expect(idx.isFresh('missing', 0)).toBe(false);
	});

	it('survives a save and load, and drops damaged entries', () => {
		const idx = new TileIndex();
		idx.put('a', meta(10, 1));
		idx.put('b', meta(20, 2));
		const copy = TileIndex.from(JSON.parse(JSON.stringify(idx)));
		expect(copy.total).toBe(30);
		expect(TileIndex.from({ a: { size: 'x' }, b: null, c: meta(5, 1) }).total).toBe(5);
		expect(TileIndex.from(null).count).toBe(0);
	});
});
