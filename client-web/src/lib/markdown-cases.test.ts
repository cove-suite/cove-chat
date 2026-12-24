import { describe, expect, it } from 'vitest';

import cases from '../../../docs/formatting-cases.json';
import { parseMarkdown } from './markdown';

describe('shared formatting cases', () => {
	it.each(cases)('$name', ({ text, tree }) => {
		expect(parseMarkdown(text)).toEqual(tree);
	});
});
