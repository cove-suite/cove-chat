import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>('../**/*.{ts,tsx}', { eager: true, query: '?raw', import: 'default' });

/**
 * The Docker image is built from client-web alone. An import of a file elsewhere in the repository works here and in CI,
 * and then stops the release. Files shared with the other clients are loaded with import.meta.glob, in tests only.
 */
describe('client-web stands on its own', () => {
	it('imports nothing from outside its folder', () => {
		const outside = Object.entries(sources).flatMap(([file, code]) => {
			// '../lib/a.ts' is one folder below src; reaching client-web itself takes one step more.
			const steps = file.replace(/^\.\.\//, '').replace(/^\.\//, 'test/').split('/').length;
			return [...code.matchAll(/(?:from|import)\s*\(?\s*['"]((?:\.\.\/)+)[^'"]*['"]/g)]
				.filter((m) => m[1].length / 3 > steps)
				.map((m) => `${file}: ${m[0]}`);
		});
		expect(Object.keys(sources).length).toBeGreaterThan(100);
		expect(outside).toEqual([]);
	});
});
