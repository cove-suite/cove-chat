import { describe, expect, it } from 'vitest';

import { isPublicOsmTileUrl, parseDomains, sameValue } from './config-values';

describe('parseDomains', () => {
	it('splits on commas and spaces and lower-cases', () => {
		expect(parseDomains(' Chat.Example.org, b.fed.test  c.fed.test,')).toEqual(['chat.example.org', 'b.fed.test', 'c.fed.test']);
		expect(parseDomains('')).toEqual([]);
	});
});

describe('sameValue', () => {
	it('compares lists by content', () => {
		expect(sameValue(['a'], ['a'])).toBe(true);
		expect(sameValue(['a'], ['a', 'b'])).toBe(false);
		expect(sameValue(3, 3)).toBe(true);
		expect(sameValue('a', ['a'])).toBe(false);
	});
});

describe('isPublicOsmTileUrl', () => {
	it('spots the public OpenStreetMap hosts, with or without placeholders', () => {
		expect(isPublicOsmTileUrl('https://tile.openstreetmap.org/{z}/{x}/{y}.png')).toBe(true);
		expect(isPublicOsmTileUrl('https://a.tile.openstreetmap.org/{z}/{x}/{y}.png')).toBe(true);
	});
	it('lets your own host through', () => {
		expect(isPublicOsmTileUrl('https://tiles.example.org/{z}/{x}/{y}.png')).toBe(false);
		expect(isPublicOsmTileUrl('https://notopenstreetmap.org/{z}/{x}/{y}.png')).toBe(false);
		expect(isPublicOsmTileUrl('nonsense')).toBe(false);
		expect(isPublicOsmTileUrl(7)).toBe(false);
	});
});
