import { act, renderHook } from '@testing-library/react';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { ChannelCommand } from '../types/bots.types';

const items: ChannelCommand[] = Array.from({ length: 10 }, (_, i) => ({ bot_id: 'b', bot_username: 'ops', name: `c${i}`, description: '' }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'fa' } }) }));
const data = { items };
vi.mock('./use-bots', () => ({ useGetChannelCommands: () => ({ data }), useSendInteraction: () => ({ mutateAsync: vi.fn() }) }));

import { useSlashCommands } from './use-slash-commands';

const channel = (id = 'dm') => ({ id, member_names: {} }) as never;
const key = (k: string) => ({ key: k, preventDefault: vi.fn() }) as unknown as React.KeyboardEvent<HTMLElement>;
const setup = (text = '') => renderHook((p: { text: string; id: string }) => useSlashCommands(channel(p.id), p.text), { initialProps: { text, id: 'dm' } });

describe('the command Menu', () => {
	it('lists every command, not only the first suggestions, and closes again', () => {
		const { result } = setup();
		expect(result.current.isOpen).toBe(false);
		act(() => result.current.toggleMenu());
		expect(result.current.isOpen).toBe(true);
		expect(result.current.matches).toHaveLength(10);
		act(() => result.current.toggleMenu());
		expect(result.current.isOpen).toBe(false);
	});

	it('closes when the text or the chat changes, so Enter sends the message', () => {
		const { result, rerender } = setup();
		act(() => result.current.toggleMenu());
		rerender({ text: 'hi', id: 'dm' });
		expect(result.current.isOpen).toBe(false);
		expect(result.current.handleKey(key('Enter'))).toBeUndefined();
		rerender({ text: '', id: 'other' });
		expect(result.current.isOpen).toBe(false);
	});

	it('is driven by the arrow keys and Escape', () => {
		const { result } = setup();
		act(() => result.current.toggleMenu());
		// Nothing is chosen yet, so Enter must not run a command.
		expect(result.current.selectedIndex).toBe(-1);
		expect(result.current.handleKey(key('Enter'))).toBeUndefined();
		act(() => void result.current.handleKey(key('ArrowUp')));
		expect(result.current.handleKey(key('Enter'))).toEqual({ pick: items[9] });
		act(() => void result.current.handleKey(key('Escape')));
		expect(result.current.isOpen).toBe(false);
	});

	it('closes the suggestions of a typed slash, and opens the full list after that', () => {
		const { result } = setup('/');
		expect(result.current.matches).toHaveLength(8);
		act(() => result.current.toggleMenu());
		expect(result.current.isOpen).toBe(false);
		act(() => result.current.toggleMenu());
		expect(result.current.matches).toHaveLength(10);
	});
});

describe('picking a command with a label', () => {
	it('inserts the name that was shown, with the bot when another one answers to it', () => {
		const task = { bot_id: 'b', bot_username: 'ops', name: 'task', description: '', labels: { fa: { name: 'کار' } } };
		const other = { bot_id: 'c', bot_username: 'hr', name: 'work', description: '', labels: { ar: { name: 'كار' } } };
		items.splice(0, items.length, task);
		expect(setup().result.current.pick(task)).toBe('/کار ');
		items.push(other);
		expect(setup().result.current.pick(task)).toBe('/کار@ops ');
	});

	it('inserts the a-z name when the label is the name of another command', () => {
		const task = { bot_id: 'b', bot_username: 'ops', name: 'task', description: '', labels: { fa: { name: 'job' } } };
		items.splice(0, items.length, task, { ...task, name: 'job', labels: { fa: { name: 'x' } } });
		expect(setup().result.current.pick(task)).toBe('/task ');
	});
});
