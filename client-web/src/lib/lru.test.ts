import { describe, expect, it } from 'vitest';

import { LRU } from './lru';

describe('LRU', () => {
	it('drops the least recently used entry past its size', () => {
		const c = new LRU<string, number>(2);
		c.set('a', 1);
		c.set('b', 2);
		c.get('a');
		c.set('c', 3);
		expect(c.has('b')).toBe(false);
		expect(c.get('a')).toBe(1);
		expect(c.get('c')).toBe(3);
		expect(c.size).toBe(2);
	});

	it('replaces a value without growing', () => {
		const c = new LRU<string, number>(2);
		c.set('a', 1);
		c.set('a', 2);
		expect(c.size).toBe(1);
		expect(c.get('a')).toBe(2);
	});
});
