import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/Avatar', () => ({ Avatar: () => null }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

import type { ChannelCommand } from '../types/bots.types';
import { SlashPopup } from './slash-popup';

const LONG = 'Instructor: customize Professor Twin for this channel (name=... | course=... | prompt=...)';
const commands: ChannelCommand[] = [
	{
		bot_id: 'b1',
		bot_username: 'prof_twin',
		name: 'set_persona',
		description: LONG,
		options: [{ name: 'args', description: 'key=value pairs', type: 'string', required: true }],
	},
	{ bot_id: 'b1', bot_username: 'prof_twin', name: 'guide', description: 'Show the guide' },
];

describe('SlashPopup', () => {
	it('keeps the name and options on one line and shortens a long description', () => {
		render(<SlashPopup items={commands} selectedIndex={0} onHover={() => undefined} onPick={() => undefined} onDismiss={() => undefined} />);
		const usage = screen.getByText('/set_persona <args>');
		expect(usage.getAttribute('dir')).toBe('ltr');
		expect(usage.className).toContain('truncate');
		const desc = screen.getAllByTestId('slash-description')[0];
		expect(desc.className).toContain('truncate');
		expect(desc.getAttribute('dir')).toBe('auto');
		expect(desc.textContent).toContain(LONG);
	});

	it('has the full text as the tooltip of the row', () => {
		render(<SlashPopup items={commands} selectedIndex={0} onHover={() => undefined} onPick={() => undefined} onDismiss={() => undefined} />);
		const row = screen.getAllByRole('option')[0];
		expect(row.getAttribute('title')).toContain(LONG);
		expect(row.getAttribute('title')).toContain('/set_persona <args>');
	});

	it('picks and hovers rows', () => {
		const onPick = vi.fn();
		const onHover = vi.fn();
		render(<SlashPopup items={commands} selectedIndex={0} onHover={onHover} onPick={onPick} onDismiss={() => undefined} />);
		const row = screen.getAllByRole('option')[1];
		fireEvent.mouseEnter(row);
		fireEvent.click(row);
		expect(onHover).toHaveBeenCalledWith(1);
		expect(onPick).toHaveBeenCalledWith(commands[1]);
	});

	it('follows the selection in a browser whose scrollIntoView returns a promise', () => {
		const scroll = vi.fn(() => Promise.resolve());
		Element.prototype.scrollIntoView = scroll as never;
		const props = { items: commands, onHover: () => undefined, onPick: () => undefined, onDismiss: () => undefined };
		const { rerender, unmount } = render(<SlashPopup {...props} selectedIndex={0} />);
		rerender(<SlashPopup {...props} selectedIndex={1} />);
		expect(scroll).toHaveBeenCalledTimes(2);
		expect(() => unmount()).not.toThrow();
		delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
	});

	it('closes on a press, focus or Escape elsewhere, not on the list, the Menu button or the text', () => {
		const onDismiss = vi.fn();
		render(
			<>
				<button data-testid="command-menu" />
				<div data-chat-input="true" data-testid="text" />
				<button data-testid="settings" />
				<SlashPopup items={commands} selectedIndex={0} onHover={() => undefined} onPick={() => undefined} onDismiss={onDismiss} />
			</>,
		);
		for (const inside of [screen.getByTestId('command-menu'), screen.getByTestId('text'), screen.getAllByRole('option')[0]]) fireEvent.pointerDown(inside);
		expect(onDismiss).not.toHaveBeenCalled();
		fireEvent.pointerDown(screen.getByTestId('settings'));
		expect(onDismiss).toHaveBeenCalledTimes(1);
		screen.getByTestId('settings').focus();
		expect(onDismiss).toHaveBeenCalledTimes(2);
		fireEvent.keyDown(document.body, { key: 'Escape' });
		expect(onDismiss).toHaveBeenCalledTimes(3);
	});
});
