import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import '@/i18n';
import { useChannelStore } from '@/store/store';
import { MarkdownText } from './markdown-text';

const cover = vi.hoisted(() => ({ reveal: vi.fn(), stop: vi.fn() }));
const coverSpoiler = vi.hoisted(() => vi.fn());
vi.mock('@/lib/spoiler-dust', () => ({ coverSpoiler }));

const rowClick = vi.fn();

afterEach(() => {
	act(() => useChannelStore.setState({ activeChannel: { id: `left-${Math.random()}` } as never }));
	vi.clearAllMocks();
});

const draw = (text: string) => {
	coverSpoiler.mockReturnValue(cover);
	return render(
		<div onClick={rowClick}>
			<MarkdownText text={text} />
		</div>,
	);
};

describe('hidden text in a message', () => {
	it('is one button that says nothing about the content, with every word in its own element', async () => {
		const { container } = draw('Yes! ||the **gardener** did `it` https://example.com @sara||');
		const button = await screen.findByRole('button', { name: 'Hidden text' });
		const inner = button.querySelector('[aria-hidden="true"]')!;
		expect(inner).toHaveAttribute('inert');
		expect(inner.className).toContain('select-none');
		const words = [...button.querySelectorAll('[data-w]')].map((w) => w.textContent);
		expect(words).toEqual(['the', 'gardener', 'did', 'it', 'https://example.com', '@sara']);
		expect(container.textContent).toContain('Yes! ');
		await waitFor(() => expect(coverSpoiler).toHaveBeenCalledWith(button));
	});

	it.each(['Enter', ' '])('uncovers every hidden part of the message with the %j key', async (key) => {
		const { container } = draw('||one|| and ||two||');
		await waitFor(() => expect(coverSpoiler).toHaveBeenCalledTimes(2));
		const [first] = screen.getAllByRole('button', { name: 'Hidden text' });
		expect(first).toHaveAttribute('tabindex', '0');
		fireEvent.keyDown(first, { key });
		expect(screen.queryByRole('button')).toBeNull();
		await waitFor(() => expect(cover.reveal).toHaveBeenCalledTimes(2));
		await waitFor(() => expect(container.querySelector('[data-w]')).toBeNull(), { timeout: 2000 });
		expect(cover.stop).toHaveBeenCalled();
		expect(container.textContent).toBe('one and two');
	});

	it('reveals from the tapped point, stays uncovered when drawn again, and is covered after leaving the chat', async () => {
		const first = draw('||see [this](https://example.com)||');
		await waitFor(() => expect(coverSpoiler).toHaveBeenCalled());
		fireEvent.click(screen.getByRole('button'), { clientX: 12, clientY: 34 });
		await waitFor(() => expect(cover.reveal).toHaveBeenCalledWith(12, 34));
		expect(rowClick).not.toHaveBeenCalled();
		await waitFor(() => expect(first.container.querySelector('[data-w]')).toBeNull(), { timeout: 2000 });
		first.unmount();

		draw('||see [this](https://example.com)||');
		await waitFor(() => expect(screen.getByRole('link')).toBeInTheDocument());
		expect(screen.queryByRole('button')).toBeNull();

		act(() => useChannelStore.setState({ activeChannel: { id: 'other' } as never }));
		expect(screen.getByRole('button', { name: 'Hidden text' })).toBeInTheDocument();
	});
});
