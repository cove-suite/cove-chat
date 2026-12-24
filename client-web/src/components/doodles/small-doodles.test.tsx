import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import * as small from './small-doodles';

describe('small doodles', () => {
	it.each(Object.entries(small))('%s stays small and takes the colour of its surface', (_name, Art) => {
		const { container } = render(<Art surface="card" />);
		const svg = container.querySelector('svg')!;
		expect(svg.getAttribute('class')).toMatch(/max-h-(20|24)\b/);
		expect(svg.getAttribute('class')).not.toContain('max-h-44');
		expect(svg.getAttribute('aria-hidden')).toBe('true');
		expect(svg.style.getPropertyValue('--doodle-paper')).toBe('hsl(var(--card))');
	});
});
