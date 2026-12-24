import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import '@/i18n';
import { formattingGuideUrl } from './formatting-guide-url';
import { FormattingTab } from './FormattingTab';

describe('FormattingTab', () => {
	it('lists the syntax in a table and renders the examples', async () => {
		render(<FormattingTab />);
		expect(screen.getByRole('heading', { name: 'Formatting' })).toBeTruthy();
		for (const column of ['Style', 'You type', 'You get']) expect(screen.getByRole('columnheader', { name: column })).toBeTruthy();
		for (const syntax of ['**bold**', '*italic*', '~~done~~', '`code`', '[Cove](https://covechat.dev)', '> quote', '```python', '$a^2 + b^2$']) {
			expect(screen.getByText(syntax).getAttribute('dir')).toBe('ltr');
		}
		expect(document.querySelector('del')?.textContent).toBe('done');
		expect(document.querySelector('blockquote')?.textContent).toBe('quote');
		expect(screen.getByText(/for a dollar sign/).textContent).toContain('Write \\$ for a dollar sign. Prices like $5 stay as they are.');
		expect(screen.getByRole('link', { name: 'Open the full guide' }).getAttribute('href')).toBe('https://covechat.dev/docs/clients/message-formatting/');
		await waitFor(() => expect(document.querySelector('math msup')).not.toBeNull());
	});

	it('links the guide in the reader’s language when the website has it', () => {
		expect(formattingGuideUrl('fa')).toBe('https://covechat.dev/fa/docs/clients/message-formatting/');
		expect(formattingGuideUrl('ru-RU')).toBe('https://covechat.dev/ru/docs/clients/message-formatting/');
		expect(formattingGuideUrl('de')).toBe('https://covechat.dev/docs/clients/message-formatting/');
	});
});
