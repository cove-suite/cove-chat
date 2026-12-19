import { describe, expect, it, vi } from 'vitest';

const withHeaders = vi.fn();
vi.mock('@/api/client', () => ({
	apiClient: { get: vi.fn(), post: vi.fn() },
	apiGetBinaryWithHeaders: (...a: unknown[]) => withHeaders(...a),
	request: <T,>(p: Promise<T>) => p,
}));

import { apiGetTile, DEFAULT_TILE_MAX_AGE_SEC, parseMaxAge } from './maps.api';

describe('tile responses', () => {
	it('reads the max age the server sends (its cache_days)', () => {
		expect(parseMaxAge('private, max-age=604800')).toBe(604800);
		expect(parseMaxAge('max-age=0')).toBe(0);
	});
	it('falls back to a week when the header is missing or odd', () => {
		expect(parseMaxAge(undefined)).toBe(DEFAULT_TILE_MAX_AGE_SEC);
		expect(parseMaxAge('no-store')).toBe(DEFAULT_TILE_MAX_AGE_SEC);
	});
	it('returns the bytes with the max age', async () => {
		const data = new ArrayBuffer(3);
		withHeaders.mockResolvedValue({ data, headers: { 'cache-control': 'private, max-age=86400' } });
		expect(await apiGetTile('/api/maps/tiles/1/0/0.png')).toEqual({ bytes: data, maxAge: 86400 });
	});
});
