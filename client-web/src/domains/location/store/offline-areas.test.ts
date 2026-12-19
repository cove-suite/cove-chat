import { beforeEach, describe, expect, it, vi } from 'vitest';

const noteArea = vi.fn(() => Promise.resolve());
const keepTile = vi.fn(() => Promise.resolve());
vi.mock('../api/maps.api', () => ({ apiNoteArea: (...a: unknown[]) => noteArea(...(a as [])) }));
vi.mock('./tile-cache', () => ({ keepTile: (...a: unknown[]) => keepTile(...(a as [])) }));

import { areaTiles, MAX_AREA_TILES, noteSharedArea, resetNotedAreas } from './offline-areas';
import { useMapPrefs } from './map-prefs';

describe('areaTiles', () => {
	it('covers 2 km up to zoom 16 with about a hundred and fifty tiles, lowest zoom first', () => {
		const t = areaTiles(41.0256, 28.9744, 2, 10, 16);
		expect(t.length).toBeGreaterThan(30);
		expect(t.length).toBeLessThan(400);
		expect(t[0].z).toBe(10);
		expect(t[t.length - 1].z).toBe(16);
		for (let i = 1; i < t.length; i++) expect(t[i].z).toBeGreaterThanOrEqual(t[i - 1].z);
	});
	it('is capped, and wraps at the date line', () => {
		expect(areaTiles(41, 29, 10, 10, 19)).toHaveLength(MAX_AREA_TILES);
		for (const t of areaTiles(0, 179.99, 5, 10, 12)) expect(t.x).toBeLessThan(2 ** t.z);
	});
	it('is empty for nonsense', () => {
		expect(areaTiles(NaN, 0, 2, 10, 16)).toEqual([]);
		expect(areaTiles(0, 0, 0, 10, 16)).toEqual([]);
		expect(areaTiles(0, 0, 2, 16, 10)).toEqual([]);
	});
});

describe('noteSharedArea', () => {
	const on = { areaCache: true, radiusKm: 1, maxZoom: 11 };
	beforeEach(() => {
		noteArea.mockClear();
		keepTile.mockClear();
		resetNotedAreas();
		useMapPrefs.setState({ offline: false });
	});
	it('does nothing when the server has the area cache off', () => {
		useMapPrefs.setState({ offline: true });
		noteSharedArea(41, 29, { ...on, areaCache: false });
		expect(noteArea).not.toHaveBeenCalled();
		expect(keepTile).not.toHaveBeenCalled();
	});
	it('tells the server once per area, and keeps nothing on the device while offline is off', () => {
		noteSharedArea(41, 29, on);
		noteSharedArea(41.0001, 29.0001, on);
		expect(noteArea).toHaveBeenCalledTimes(1);
		expect(keepTile).not.toHaveBeenCalled();
	});
	it('keeps the area tiles when "Keep maps for offline" is on, once', () => {
		useMapPrefs.setState({ offline: true });
		noteSharedArea(41, 29, on);
		const n = keepTile.mock.calls.length;
		expect(n).toBe(areaTiles(41, 29, 1, 10, 11).length);
		noteSharedArea(41, 29, on);
		expect(keepTile.mock.calls.length).toBe(n);
	});
});
