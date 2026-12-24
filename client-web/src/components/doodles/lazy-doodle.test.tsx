import { render, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';

import { NoBotsDoodle } from './doodles';

it('holds the space at once and draws when the art has loaded', async () => {
	const { container } = render(<NoBotsDoodle surface="card" className="max-h-24" />);
	const frame = container.querySelector('svg')!;
	const viewBox = frame.getAttribute('viewBox');
	expect(viewBox).toBeTruthy();
	expect(container.querySelector('path')).toBeNull();

	await waitFor(() => expect(container.querySelector('path')).not.toBeNull());
	const drawn = container.querySelector('svg')!;
	expect(drawn.getAttribute('viewBox')).toBe(viewBox);
	expect(drawn.getAttribute('class')).toContain('max-h-24');
});
