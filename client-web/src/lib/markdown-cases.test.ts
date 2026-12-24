import { describe, expect, it } from 'vitest';

import { parseMarkdown } from './markdown';

// Loaded by pattern, not imported: the Docker image is built from client-web alone, where the shared file is missing and
// an import of it would stop the type check.
const files = import.meta.glob<{ name: string; text: string; tree: unknown }[]>('../../../docs/formatting-cases.json', {
	eager: true,
	import: 'default',
});
const cases = Object.values(files).flat();

describe('shared formatting cases', () => {
	it('finds the shared cases', () => {
		expect(cases.length).toBeGreaterThan(0);
	});
	it.each(cases)('$name', ({ text, tree }) => {
		expect(parseMarkdown(text)).toEqual(tree);
	});
});
