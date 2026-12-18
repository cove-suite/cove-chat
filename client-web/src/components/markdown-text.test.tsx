import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import '@/i18n';
import { MarkdownText } from './markdown-text';

describe('MarkdownText', () => {
	it('renders emphasis, code and safe external links', () => {
		const { container } = render(<MarkdownText text={'**bold** and `code` [site](https://example.com)'} />);
		expect(container.querySelector('strong')?.textContent).toBe('bold');
		expect(container.querySelector('code')?.textContent).toBe('code');
		const a = container.querySelector('a');
		expect(a?.getAttribute('href')).toBe('https://example.com');
		expect(a?.getAttribute('target')).toBe('_blank');
		expect(a?.getAttribute('rel')).toContain('noopener');
	});

	it('keeps a link in one piece: it moves to the next line, and only breaks mid-word when it cannot fit at all', () => {
		const { container } = render(<MarkdownText text={'ممتاز الرابط هنا https://covechat.dev/docs وأيضا'} />);
		const a = container.querySelector('a');
		expect(a?.className).not.toContain('break-all');
		expect(a?.className).toContain('[overflow-wrap:anywhere]');
		expect(a?.getAttribute('dir')).toBe('ltr');
		expect(a?.className).toContain('[unicode-bidi:isolate]');
	});

	it('never creates elements from raw html or unsafe links', () => {
		const { container } = render(
			<MarkdownText text={'<img src=x onerror=alert(1)> <script>x()</script> [x](javascript:alert(1))'} />,
		);
		expect(container.querySelector('img,script')).toBeNull();
		expect(container.querySelector('a')).toBeNull();
		expect(container.textContent).toContain('<script>x()</script>');
	});

	it('renders release notes as headings, lists and commit links', () => {
		const md = '## [1.0.0](https://github.com/o/r/compare/a...b) (2026-01-01)\n\n### Features\n\n* **web:** thing ([abc](https://github.com/o/r/commit/abc))';
		const { container } = render(<MarkdownText mode="document" text={md} />);
		expect(container.querySelector('h2')).not.toBeNull();
		expect(container.querySelector('h3')?.textContent).toBe('Features');
		expect(container.querySelectorAll('li')).toHaveLength(1);
		expect(container.querySelectorAll('a')).toHaveLength(2);
		expect(container.textContent).not.toContain('**');
	});

	it('keeps single newlines inside a document paragraph, like a system notice', () => {
		const { container } = render(
			<MarkdownText mode="document" text={'New login to your account\n\nDevice: Desktop\nIP address: 203.0.113.9\nLocation: Izmir, Türkiye'} />,
		);
		const paragraphs = container.querySelectorAll('p');
		expect(paragraphs).toHaveLength(2);
		// The detail lines are one paragraph that still breaks where the author broke it.
		expect(paragraphs[1].className).toContain('whitespace-pre-wrap');
		expect(paragraphs[1].textContent).toContain('Device: Desktop');
		expect(paragraphs[1].textContent).toContain('Location: Izmir, Türkiye');
	});

	it('copies a fenced code block with its copy button', async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.assign(navigator, { clipboard: { writeText } });
		render(<MarkdownText text={'```js\nlet a = 1;\n```'} />);
		fireEvent.click(await screen.findByRole('button'));
		await waitFor(() => expect(writeText).toHaveBeenCalledWith('let a = 1;'));
	});
});

describe('MarkdownText rich format', () => {
	it('shows a labelled code block plain at first, then coloured in the same box', async () => {
		const { container } = render(<MarkdownText text={'```go\nfunc main() {}\n```'} />);
		const code = container.querySelector('pre code')!;
		expect(code.textContent).toBe('func main() {}');
		expect(screen.getByText('go')).toBeTruthy();
		await waitFor(() => expect(container.querySelector('pre code .tok-keyword')?.textContent).toBe('func'));
		// colouring never changes the text, so the box keeps its size
		expect(container.querySelector('pre code')!.textContent).toBe('func main() {}');
	});

	it('collapses blocks over 15 lines and expands them', async () => {
		const lines = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n');
		const { container } = render(<MarkdownText text={'```\n' + lines + '\n```'} />);
		await screen.findByRole('button', { name: /Show all 40 lines/ });
		expect((container.querySelector('pre') as HTMLElement).style.maxHeight).toBe(`${15 * 18 + 10}px`);
		fireEvent.click(await screen.findByRole('button', { name: /Show all 40 lines/ }));
		await waitFor(() => expect((container.querySelector('pre') as HTMLElement).style.maxHeight).toBe(''));
		expect(screen.queryByRole('button', { name: /Show all 40 lines/ })).toBeNull();
	});

	it('does not collapse a short block', async () => {
		const { container } = render(<MarkdownText text={'```py\nprint(1)\n```'} />);
		await screen.findByRole('button');
		expect((container.querySelector('pre') as HTMLElement).style.maxHeight).toBe('');
		expect(screen.getAllByRole('button')).toHaveLength(1);
	});

	it('draws inline and display maths as MathML', async () => {
		const { container } = render(<MarkdownText text={'so $x^2$ and\n$$\\frac{1}{n}$$\ndone'} />);
		await waitFor(() => expect(container.querySelectorAll('math')).toHaveLength(2));
		expect(container.querySelector('math[display="block"] mfrac')).not.toBeNull();
		expect(container.querySelector('math[display="inline"] msup')).not.toBeNull();
	});

	it('keeps prices as text and unsupported maths as its source in code style', async () => {
		const { container } = render(<MarkdownText text={'it costs $5 and $10 but $\\foo$ is odd'} />);
		await waitFor(() => expect(container.querySelector('code')?.textContent).toBe('$\\foo$'));
		expect(container.querySelector('math')).toBeNull();
		expect(container.textContent).toContain('it costs $5 and $10 but');
	});

	it('stops drawing formulas after 50 in one message', async () => {
		const text = Array.from({ length: 52 }, (_, i) => `$a_${i}$`).join(' ');
		const { container } = render(<MarkdownText text={text} />);
		await waitFor(() => expect(container.querySelectorAll('math').length).toBe(50));
		expect(container.querySelectorAll('code')).toHaveLength(2);
	});

	it('parses a message once per cache key', async () => {
		const markdown = await import('@/lib/markdown');
		const spy = vi.spyOn(markdown, 'parseMarkdown');
		const view = render(<MarkdownText text="stable text" cacheKey="m1:" />);
		view.unmount();
		render(<MarkdownText text="stable text" cacheKey="m1:" />);
		expect(spy).toHaveBeenCalledTimes(1);
		spy.mockRestore();
	});
});
