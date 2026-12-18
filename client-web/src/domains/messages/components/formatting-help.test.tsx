import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import '@/i18n';
import { FormattingHelp } from './formatting-help';

describe('FormattingHelp', () => {
	it('opens a Formatting popover that lists the syntax and renders the examples', async () => {
		render(<FormattingHelp buttonClass="x" iconSize={18} />);
		fireEvent.click(screen.getByRole('button', { name: 'Formatting' }));
		expect(await screen.findByText('**bold**')).toBeTruthy();
		for (const syntax of ['*italic*', '`code`', '```python', '$a^2+b^2$', '$$\\frac{1}{n}$$', '> quote']) expect(screen.getByText(syntax)).toBeTruthy();
		expect(screen.getByText(/for a dollar sign/).textContent).toContain('Write \\$ for a dollar sign. Prices like $5 stay as they are.');
		await waitFor(() => expect(document.querySelector('math msup')).not.toBeNull());
	});
});
