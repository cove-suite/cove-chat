import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const loaded = new Map<string, string>();
const prefetched: string[] = [];
vi.mock('../hooks/use-maps-info', () => ({ useMapsInfo: () => ({ area: { areaCache: false, radiusKm: 2, maxZoom: 16 } }) }));
vi.mock('../store/tile-cache', () => ({
	peekTile: (p: string) => loaded.get(p) ?? null,
	// Never resolves: the tiles on screen stay "loading".
	loadTile: () => new Promise(() => undefined),
	prefetchTile: (p: string) => {
		prefetched.push(p);
		return Promise.resolve();
	},
}));
vi.mock('../store/offline-areas', () => ({ noteSharedArea: vi.fn() }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

import { tilePath, tilePlacements } from '../utils/location';
import { TileMap } from './tile-map';

const centre = { lat: 41.0256, lng: 28.9744 };

describe('TileMap', () => {
	beforeEach(() => {
		// jsdom has no layout: give every element the box the tests expect.
		Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 320 });
		Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 180 });
		loaded.clear();
		prefetched.length = 0;
	});

	it('draws a lower-zoom tile in place of a tile that is still loading, never an empty grid', () => {
		const wanted = tilePlacements(centre, 14.5, 320, 180);
		for (const t of wanted) loaded.set(tilePath(t.z - 1, t.x >> 1, t.y >> 1), `blob:parent-${t.x >> 1}-${t.y >> 1}`);
		const { container } = render(<TileMap center={centre} zoom={14.5} attribution="x" className="h-[180px] w-[320px]" />);
		const holders = container.querySelectorAll('[data-placeholder="true"]');
		expect(holders.length).toBe(wanted.length);
		// Each stand-in is the parent drawn twice as large, clipped to the child's square.
		const img = holders[0].querySelector('img')!;
		expect(Number.parseFloat(img.style.width)).toBeCloseTo(2 * Number.parseFloat((holders[0] as HTMLElement).style.width), 0);
	});

	it('draws the real tile at its fractional size once it is in memory', () => {
		const wanted = tilePlacements(centre, 14.5, 320, 180);
		for (const t of wanted) loaded.set(tilePath(t.z, t.x, t.y), `blob:${t.x}-${t.y}`);
		const { container } = render(<TileMap center={centre} zoom={14.5} attribution="x" className="h-[180px] w-[320px]" />);
		const imgs = container.querySelectorAll('img');
		expect(imgs.length).toBe(wanted.length);
		expect(Math.abs(Number.parseFloat((imgs[0] as HTMLElement).style.width) - 362)).toBeLessThanOrEqual(1);
		expect(container.querySelectorAll('[data-placeholder]').length).toBe(0);
	});

	it('shows nothing extra when neither the tile nor a parent is cached (yet)', () => {
		const { container } = render(<TileMap center={centre} zoom={14.5} attribution="x" />);
		expect(container.querySelectorAll('img').length).toBe(0);
	});
});
