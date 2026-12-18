import { describe, expect, it } from 'vitest';

import {
	applyLiveEvent,
	buildLocationBody,
	distanceMeters,
	formatCoords,
	geoErrorKey,
	liveView,
	locationErrorKey,
	mapLinks,
	minutesLeft,
	parseLocationBody,
	project,
	shouldSend,
	tilePath,
	unproject,
	validLatLng,
	visibleTiles,
	shortAddress,
} from './location';

const NOW = new Date('2026-12-18T12:00:00Z');

describe('parseLocationBody', () => {
	it('reads a place', () => {
		const b = parseLocationBody('{"v":1,"lat":41.0082,"lng":28.9784,"acc":12,"name":"Galata","address":"Istanbul"}');
		expect(b).toEqual({ v: 1, lat: 41.0082, lng: 28.9784, acc: 12, name: 'Galata', address: 'Istanbul' });
	});
	it('reads a live share', () => {
		expect(parseLocationBody('{"v":1,"lat":1,"lng":2,"live":{"until":"2026-12-18T13:00:00Z"}}')?.live?.until).toBe('2026-12-18T13:00:00Z');
	});
	it.each([
		['not json', 'nope'],
		['empty', ''],
		['array', '[]'],
		['latitude out of range', '{"lat":91,"lng":0}'],
		['longitude out of range', '{"lat":0,"lng":181}'],
		['strings instead of numbers', '{"lat":"1","lng":"2"}'],
		['missing longitude', '{"lat":1}'],
	])('rejects %s', (_label, text) => {
		expect(parseLocationBody(text)).toBeNull();
	});
	it('drops a nonsense accuracy and a bad live block instead of failing', () => {
		const b = parseLocationBody('{"lat":1,"lng":2,"acc":-5,"live":{"until":"soon"}}');
		expect(b).toEqual({ v: 1, lat: 1, lng: 2 });
	});
});

describe('buildLocationBody', () => {
	it('rounds, trims and adds the live end time', () => {
		const body = JSON.parse(buildLocationBody({ lat: 41.00821234567, lng: 28.97, acc: 11.6, name: '  Cafe  ', address: ' ', liveMs: 60 * 60_000 }, NOW)!);
		expect(body).toEqual({ v: 1, lat: 41.008212, lng: 28.97, acc: 12, name: 'Cafe', live: { until: '2026-12-18T13:00:00.000Z' } });
	});
	it('refuses an impossible position', () => {
		expect(buildLocationBody({ lat: 100, lng: 0 })).toBeNull();
		expect(buildLocationBody({ lat: Number.NaN, lng: 0 })).toBeNull();
	});
	it('cuts a long name to the limit by characters', () => {
		const body = JSON.parse(buildLocationBody({ lat: 0, lng: 0, name: 'ا'.repeat(300) })!);
		expect([...body.name]).toHaveLength(200);
	});
	it('round-trips through the parser', () => {
		const text = buildLocationBody({ lat: -33.8688, lng: 151.2093, name: 'Sydney' })!;
		expect(parseLocationBody(text)).toMatchObject({ lat: -33.8688, lng: 151.2093, name: 'Sydney' });
	});
});

describe('validLatLng', () => {
	it('accepts the edges and refuses the rest', () => {
		expect(validLatLng(90, 180)).toBe(true);
		expect(validLatLng(-90, -180)).toBe(true);
		expect(validLatLng(90.1, 0)).toBe(false);
		expect(validLatLng(0, Infinity)).toBe(false);
		expect(validLatLng(undefined, 0)).toBe(false);
	});
});

describe('live throttle', () => {
	const last = { lastAt: 1_000_000, lastLat: 10, lastLng: 10 };
	const here = { lat: 10, lng: 10 };
	// About 30 m north.
	const moved = { lat: 10.00027, lng: 10 };
	it('always sends the first reading', () => {
		expect(shouldSend(undefined, here, 5)).toBe(true);
	});
	it('never sends within 10 s, even after moving far', () => {
		expect(shouldSend(last, { lat: 11, lng: 11 }, 1_000_000 + 9_999)).toBe(false);
	});
	it('after 10 s sends only when moved more than 15 m', () => {
		expect(shouldSend(last, here, 1_000_000 + 10_000)).toBe(false);
		expect(shouldSend(last, { lat: 10.00005, lng: 10 }, 1_000_000 + 20_000)).toBe(false);
		expect(shouldSend(last, moved, 1_000_000 + 10_000)).toBe(true);
	});
	it('sends a heartbeat after 60 s without movement', () => {
		expect(shouldSend(last, here, 1_000_000 + 59_999)).toBe(false);
		expect(shouldSend(last, here, 1_000_000 + 60_000)).toBe(true);
	});
});

describe('distanceMeters', () => {
	it('is zero for the same point and about 111 km per degree of latitude', () => {
		expect(distanceMeters({ lat: 5, lng: 5 }, { lat: 5, lng: 5 })).toBe(0);
		expect(distanceMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeGreaterThan(111_000);
		expect(distanceMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeLessThan(111_400);
	});
});

describe('tile maths', () => {
	it('puts the world centre in the middle of the map', () => {
		const p = project(0, 0, 2);
		expect(p.x).toBeCloseTo(512);
		expect(p.y).toBeCloseTo(512);
	});
	it('projects and unprojects back to the same point', () => {
		for (const [lat, lng, z] of [[41.0082, 28.9784, 15], [-33.87, 151.21, 8], [60, -120, 3]] as const) {
			const { x, y } = project(lat, lng, z);
			const back = unproject(x, y, z);
			expect(back.lat).toBeCloseTo(lat, 6);
			expect(back.lng).toBeCloseTo(lng, 6);
		}
	});
	it('covers the viewport with tiles and places the centre tile around the middle', () => {
		const tiles = visibleTiles({ lat: 0, lng: 0 }, 2, 300, 200);
		// At zoom 2 the centre is the corner of tiles (1,1), (2,1), (1,2) and (2,2).
		const keys = tiles.map((t) => `${t.x}/${t.y}`);
		expect(keys).toEqual(expect.arrayContaining(['1/1', '2/1', '1/2', '2/2']));
		const t22 = tiles.find((t) => t.x === 2 && t.y === 2)!;
		expect(t22.left).toBe(150);
		expect(t22.top).toBe(100);
	});
	it('wraps tile x around the date line and drops tiles beyond the poles', () => {
		const tiles = visibleTiles({ lat: 0, lng: 179.9 }, 3, 800, 200);
		expect(tiles.every((t) => t.x >= 0 && t.x < 8)).toBe(true);
		expect(tiles.some((t) => t.x === 0)).toBe(true);
		const polar = visibleTiles({ lat: 84, lng: 0 }, 2, 256, 900);
		expect(polar.every((t) => t.y >= 0 && t.y < 4)).toBe(true);
	});
	it('builds the proxy path', () => {
		expect(tilePath(3, 4, 5)).toBe('/api/maps/tiles/3/4/5.png');
	});
});

describe('liveView', () => {
	const live = { v: 1 as const, lat: 1, lng: 2, live: { until: '2026-12-18T12:42:00Z' } };
	it('is a place without a live block', () => {
		expect(liveView({ v: 1, lat: 1, lng: 2 }, undefined, '2026-12-18T11:00:00Z', NOW).kind).toBe('place');
	});
	it('is live until the end time, using the newest position', () => {
		const v = liveView(live, { lat: 3, lng: 4, updated_at: '2026-12-18T11:59:30Z', until: '2026-12-18T12:42:00Z', ended: false }, '2026-12-18T11:30:00Z', NOW);
		expect(v).toMatchObject({ kind: 'live', lat: 3, lng: 4 });
		expect(minutesLeft((v as { until: Date }).until, NOW)).toBe(42);
	});
	it('is ended when the server says so, or when the time is up', () => {
		expect(liveView(live, { lat: 3, lng: 4, updated_at: '2026-12-18T11:59:30Z', ended: true }, '2026-12-18T11:30:00Z', NOW).kind).toBe('ended');
		expect(liveView(live, undefined, '2026-12-18T11:30:00Z', new Date('2026-12-18T12:42:00Z')).kind).toBe('ended');
	});
	it('keeps the position and time of the last update once ended', () => {
		const v = liveView(live, { lat: 3, lng: 4, updated_at: '2026-12-18T11:59:30Z', ended: true }, '2026-12-18T11:30:00Z', NOW);
		expect(v).toMatchObject({ kind: 'ended', lat: 3, lng: 4 });
		expect((v as { lastSeen: Date }).lastSeen.toISOString()).toBe('2026-12-18T11:59:30.000Z');
	});
});

describe('applyLiveEvent', () => {
	it('moves the position and keeps the end time; an ended share stays ended', () => {
		const prev = { lat: 1, lng: 1, updated_at: 'a', until: 'u', ended: false };
		const next = applyLiveEvent(prev, { channel_id: 'c', message_id: 'm', lat: 2, lng: 3, updated_at: 'b' });
		expect(next).toEqual({ lat: 2, lng: 3, acc: undefined, updated_at: 'b', until: 'u', ended: false });
		expect(applyLiveEvent(next, { channel_id: 'c', message_id: 'm', lat: 2, lng: 3, updated_at: 'c', ended: true }).ended).toBe(true);
		expect(applyLiveEvent({ ...next, ended: true }, { channel_id: 'c', message_id: 'm', lat: 5, lng: 5, updated_at: 'd' }).ended).toBe(true);
	});
});

describe('links and messages', () => {
	it('builds the three map links with the position', () => {
		const l = mapLinks(41.5, 28.25, 'Café Ramiz');
		expect(l.osm).toContain('mlat=41.500000');
		expect(l.google).toContain('query=41.500000,28.250000');
		expect(l.apple).toContain('q=Caf%C3%A9%20Ramiz');
	});
	it('formats coordinates', () => {
		expect(formatCoords(41.00821, 28.97841)).toBe('41.00821, 28.97841');
	});
	it('maps browser and server errors to plain messages', () => {
		expect(geoErrorKey({ code: 1 })).toBe('location.errors.denied');
		expect(geoErrorKey({ code: 2 })).toBe('location.errors.unavailable');
		expect(geoErrorKey({ code: 3 })).toBe('location.errors.timeout');
		expect(geoErrorKey({ code: 0 })).toBe('location.errors.unsupported');
		expect(locationErrorKey('location_invalid')).toBe('location.errors.invalid');
		expect(locationErrorKey('federation_unsupported_type')).toBe('location.errors.federated');
		expect(locationErrorKey(undefined)).toBe('location.errors.failed');
	});
});

describe('shortAddress', () => {
	it('drops the name the address starts with and keeps two parts', () => {
		expect(shortAddress('Galata Tower', 'Galata Tower, Bereketzade, Beyoglu, Istanbul, Turkey')).toBe('Bereketzade, Beyoglu');
	});
	it('keeps an address that does not start with the name', () => {
		expect(shortAddress('Cafe', 'Main Street 4, Berlin, Germany')).toBe('Main Street 4, Berlin');
	});
	it('is empty without an address', () => {
		expect(shortAddress('Cafe', undefined)).toBe('');
		expect(shortAddress(undefined, 'A, B, C')).toBe('A, B');
	});
});
