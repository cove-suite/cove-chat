import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';

import '@/i18n';
import { useChatSearch } from '@/hooks/useChatSearch';
import { NO_FILTERS, type SearchFilters } from '@/lib/history-filter';
import type { IndexedMessage } from '@/lib/history-index';
import type { Channel } from '@/types/api';

const size = vi.hoisted(() => ({ width: 800 }));
vi.mock('@/hooks/use-element-size', () => ({ useElementSize: () => [{ current: null }, { width: size.width, height: 40 }] }));
const history = vi.hoisted(() => ({
	view: { entries: [] as IndexedMessage[], scanning: false, complete: true, failed: false, scanMore: () => {} },
}));
vi.mock('@/hooks/useHistoryIndex', () => ({ useHistoryIndex: () => history.view }));

// jsdom lacks the pointer-capture and scroll APIs Radix Select calls while opening.
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

import { ChatSearchBar } from './ChatSearchBar';
import { ChatSearchFilters } from './ChatSearchFilters';
import { ChatSearchPanel } from './ChatSearchPanel';

const entry = (id: string, sender: string, sent_at: string, text: string, kinds: IndexedMessage['kinds'] = []): IndexedMessage => ({
	id,
	sender_id: sender,
	sent_at,
	type: 'text',
	text,
	links: [],
	kinds,
});

const channel = { id: 'c1', members: ['u1', 'u2'], member_names: { u1: 'Alice', u2: 'Bob' } } as unknown as Channel;

/** The search as ChatArea wires it: bar in the header, list over the chat, the list stepping aside after a jump. */
function Harness({ initial, onJump, onClose = () => {} }: { initial: SearchFilters; onJump: (id: string) => void; onClose?: () => void }) {
	const [filters, setFilters] = useState(initial);
	const [listShown, setListShown] = useState(true);
	const search = useChatSearch(channel.id, filters, true);
	return (
		<>
			<ChatSearchBar
				filters={filters}
				onFiltersChange={(f) => {
					setFilters(f);
					setListShown(true);
				}}
				total={search.results.length}
				position={search.position}
				active={search.active}
				scanning={search.scanning}
				onStep={(dir) => {
					const id = search.step(dir);
					if (id) {
						setListShown(false);
						onJump(id);
					}
				}}
				onClose={onClose}
			/>
			<ChatSearchFilters
				channel={channel}
				filters={filters}
				onFiltersChange={(f) => {
					setFilters(f);
					setListShown(true);
				}}
			/>
			<div data-testid="current">{search.currentId ?? ''}</div>
			{listShown && (
				<ChatSearchPanel
					channel={channel}
					results={search.results}
					query={filters.query}
					active={search.active}
					scanning={search.scanning}
					complete={search.complete}
					failed={search.failed}
					onScanMore={search.scanMore}
					currentId={search.currentId}
					onJump={(id) => {
						search.select(id);
						setListShown(false);
						onJump(id);
					}}
				/>
			)}
		</>
	);
}

const seed = () => {
	history.view = {
		entries: [
			entry('3', 'u2', '2026-03-10T12:00:00Z', 'budget photo', ['media']),
			entry('2', 'u1', '2026-03-09T12:00:00Z', 'budget sheet', ['file']),
			entry('1', 'u1', '2026-03-01T12:00:00Z', 'hello'),
		],
		scanning: false,
		complete: true,
		failed: false,
		scanMore: () => {},
	};
};
const rows = () => screen.queryAllByRole('listitem');
const tab = (name: string) => screen.getByRole('button', { name });
const pickSender = async (name: string) => {
	fireEvent.keyDown(screen.getByRole('combobox', { name: 'Sender' }), { key: 'ArrowDown' });
	fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
};

describe('in-chat search: results list', () => {
	it('shows a hint, not results, until something is set', () => {
		seed();
		render(<Harness initial={NO_FILTERS} onJump={() => {}} />);
		expect(screen.getByText('Type a word or pick a filter to search this chat.')).toBeInTheDocument();
		expect(rows()).toHaveLength(0);
	});

	it('lists compact rows with the match highlighted and jumps to the clicked one', () => {
		seed();
		const onJump = vi.fn();
		render(<Harness initial={{ ...NO_FILTERS, query: 'sheet' }} onJump={onJump} />);
		expect(rows()).toHaveLength(1);
		const mark = within(rows()[0]).getByText('sheet');
		expect(mark.tagName).toBe('MARK');
		expect(within(rows()[0]).getByText('Alice')).toBeInTheDocument();
		fireEvent.click(screen.getByText('sheet'));
		expect(onJump).toHaveBeenCalledWith('2');
		// The list steps aside to show the chat, and the match stays the current one.
		expect(screen.queryByTestId('chat-search-panel')).toBeNull();
		expect(screen.getByTestId('current')).toHaveTextContent('2');
	});

	it('shows loading rows while scanning without results, and an empty state when nothing matches', () => {
		seed();
		history.view.scanning = true;
		const { unmount } = render(<Harness initial={{ ...NO_FILTERS, query: 'zzz' }} onJump={() => {}} />);
		expect(screen.getByTestId('chat-search-loading')).toBeInTheDocument();
		unmount();
		history.view.scanning = false;
		render(<Harness initial={{ ...NO_FILTERS, query: 'zzz' }} onJump={() => {}} />);
		expect(screen.getByText('No messages match.')).toBeInTheDocument();
		expect(screen.getByTestId('chat-search-counter')).toHaveTextContent('No results');
	});
});

describe('in-chat search: filter row', () => {
	beforeEach(() => {
		size.width = 800;
	});

	it('narrows by kind with the tabs, one at a time, and "All" lifts it', () => {
		seed();
		render(<Harness initial={{ ...NO_FILTERS, query: 'budget' }} onJump={() => {}} />);
		expect(tab('All')).toHaveAttribute('aria-pressed', 'true');
		fireEvent.click(tab('Media'));
		expect(rows()).toHaveLength(1);
		expect(tab('Media')).toHaveAttribute('aria-pressed', 'true');
		expect(tab('All')).toHaveAttribute('aria-pressed', 'false');
		fireEvent.click(tab('Files'));
		expect(tab('Media')).toHaveAttribute('aria-pressed', 'false');
		expect(rows()[0]).toHaveTextContent('Alice');
		fireEvent.click(tab('Links'));
		expect(screen.getByText('No messages match.')).toBeInTheDocument();
		fireEvent.click(tab('All'));
		expect(rows()).toHaveLength(2);
	});

	it('shows the picked sender on the sender button', async () => {
		seed();
		render(<Harness initial={{ ...NO_FILTERS, query: 'budget' }} onJump={() => {}} />);
		const sender = screen.getByRole('combobox', { name: 'Sender' });
		expect(sender).toHaveTextContent('Anyone');
		await pickSender('Alice');
		await waitFor(() => expect(rows()).toHaveLength(1));
		expect(sender).toHaveTextContent('Alice');
	});

	it('labels the date button with the range, filters with the calendar and clears the dates', async () => {
		seed();
		const year = new Date().getFullYear() === 2026 ? '' : ', 2026';
		render(<Harness initial={{ ...NO_FILTERS, from: '2026-03-05', to: '2026-03-10' }} onJump={() => {}} />);
		expect(rows()).toHaveLength(2);
		const button = screen.getByTestId('chat-search-dates');
		expect(button).toHaveTextContent(`Mar 5${year} – Mar 10${year}`);
		fireEvent.click(button);
		fireEvent.click(screen.getByRole('button', { name: 'To' }));
		// The range is bounded: days before "from" are disabled.
		expect(await screen.findByRole('gridcell', { name: /March 4, 2026/ })).toBeDisabled();
		fireEvent.click(screen.getByRole('gridcell', { name: /March 9, 2026/ }));
		await waitFor(() => expect(rows()).toHaveLength(1));
		expect(button).toHaveTextContent(`Mar 5${year} – Mar 9${year}`);
		fireEvent.click(screen.getByRole('button', { name: 'Clear dates' }));
		await waitFor(() => expect(button).toHaveTextContent('Any date'));
	}, 30_000);

	it('folds sender and dates into one button with a count in a narrow column', () => {
		seed();
		size.width = 400;
		render(<Harness initial={{ ...NO_FILTERS, query: 'budget', senderId: 'u1', from: '2026-03-05' }} onJump={() => {}} />);
		expect(screen.queryByRole('combobox', { name: 'Sender' })).toBeNull();
		const button = screen.getByTestId('chat-search-filters-button');
		expect(button).toHaveTextContent('2');
		fireEvent.click(button);
		expect(screen.getByRole('combobox', { name: 'Sender' })).toHaveTextContent('Alice');
		fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
		expect(rows()).toHaveLength(2);
		expect(screen.getByDisplayValue('budget')).toBeInTheDocument();
	});
});

describe('in-chat search: result dates', () => {
	it('says today with the time, yesterday, then the day, with the year when it is not this one', () => {
		const now = new Date();
		const at = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 12, 5).toISOString();
		history.view = { ...history.view, entries: [entry('a', 'u1', at(0), 'x one'), entry('b', 'u1', at(1), 'x two'), entry('c', 'u1', '2020-12-18T12:00:00Z', 'x three')], scanning: false };
		render(<Harness initial={{ ...NO_FILTERS, query: 'x' }} onJump={() => {}} />);
		expect(rows()[0]).toHaveTextContent(/Today, 12:05/);
		expect(rows()[1]).toHaveTextContent('Yesterday');
		expect(rows()[2]).toHaveTextContent('Dec 18, 2020');
	});
});

describe('in-chat search: navigator and keyboard', () => {
	const field = () => screen.getByRole('textbox', { name: 'Search' });

	it('counts "1 of 2" and steps older and newer with the arrow buttons, wrapping at the ends', () => {
		seed();
		const onJump = vi.fn();
		render(<Harness initial={{ ...NO_FILTERS, query: 'budget' }} onJump={onJump} />);
		expect(screen.getByTestId('chat-search-counter')).toHaveTextContent('1 of 2');

		const up = screen.getByRole('button', { name: 'Previous match' });
		const down = screen.getByRole('button', { name: 'Next match' });
		fireEvent.click(up); // first step lands on the current (newest) match
		expect(onJump).toHaveBeenLastCalledWith('3');
		fireEvent.click(up);
		expect(onJump).toHaveBeenLastCalledWith('2');
		expect(screen.getByTestId('chat-search-counter')).toHaveTextContent('2 of 2');
		fireEvent.click(up); // wraps to the newest
		expect(onJump).toHaveBeenLastCalledWith('3');
		fireEvent.click(down); // wraps to the oldest
		expect(onJump).toHaveBeenLastCalledWith('2');
	});

	it('disables the arrows when nothing matches', () => {
		seed();
		render(<Harness initial={{ ...NO_FILTERS, query: 'zzz' }} onJump={() => {}} />);
		expect(screen.getByRole('button', { name: 'Previous match' })).toBeDisabled();
		expect(screen.getByRole('button', { name: 'Next match' })).toBeDisabled();
	});

	it('moves with Enter and Shift+Enter, and with the up and down arrow keys', () => {
		seed();
		const onJump = vi.fn();
		render(<Harness initial={{ ...NO_FILTERS, query: 'budget' }} onJump={onJump} />);
		fireEvent.keyDown(field(), { key: 'Enter' });
		expect(onJump).toHaveBeenLastCalledWith('3');
		fireEvent.keyDown(field(), { key: 'Enter' });
		expect(onJump).toHaveBeenLastCalledWith('2');
		fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true });
		expect(onJump).toHaveBeenLastCalledWith('3');
		fireEvent.keyDown(field(), { key: 'ArrowUp' });
		expect(onJump).toHaveBeenLastCalledWith('2');
		fireEvent.keyDown(field(), { key: 'ArrowDown' });
		expect(onJump).toHaveBeenLastCalledWith('3');
	});

	it('closes with Escape and does not step while composing', () => {
		seed();
		const onJump = vi.fn();
		const onClose = vi.fn();
		render(<Harness initial={{ ...NO_FILTERS, query: 'budget' }} onJump={onJump} onClose={onClose} />);
		fireEvent.keyDown(field(), { key: 'Enter', isComposing: true });
		expect(onJump).not.toHaveBeenCalled();
		fireEvent.keyDown(field(), { key: 'Escape' });
		expect(onClose).toHaveBeenCalledTimes(1);
	});
});

describe('in-chat search: focus and Escape', () => {
	function Opener({ onClose = () => {} }: { onClose?: () => void }) {
		const [open, setOpen] = useState(false);
		const [tick, setTick] = useState(0);
		return (
			<>
				<textarea aria-label="Composer" />
				<button
					type="button"
					onClick={() => {
						setOpen(true);
						setTick((n) => n + 1);
					}}
				>
					open search
				</button>
				{open && (
					<ChatSearchBar
						filters={NO_FILTERS}
						onFiltersChange={() => {}}
						total={0}
						position={0}
						active={false}
						scanning={false}
						onStep={() => {}}
						onClose={onClose}
						focusTick={tick}
					/>
				)}
			</>
		);
	}

	it('focuses the field when search is opened with a button, not the composer', () => {
		seed();
		render(<Opener />);
		fireEvent.click(screen.getByRole('button', { name: 'open search' }));
		expect(screen.getByRole('textbox', { name: 'Search' })).toHaveFocus();
	});

	it('takes the focus back when it is opened again while already open (Ctrl+F)', () => {
		seed();
		render(<Opener />);
		fireEvent.click(screen.getByRole('button', { name: 'open search' }));
		screen.getByRole('textbox', { name: 'Composer' }).focus();
		fireEvent.click(screen.getByRole('button', { name: 'open search' }));
		expect(screen.getByRole('textbox', { name: 'Search' })).toHaveFocus();
	});

	it('closes on Escape pressed outside any field, but not from the composer or with a dialog open', () => {
		seed();
		const onClose = vi.fn();
		render(<Opener onClose={onClose} />);
		fireEvent.click(screen.getByRole('button', { name: 'open search' }));
		fireEvent.keyDown(screen.getByRole('textbox', { name: 'Composer' }), { key: 'Escape' });
		expect(onClose).not.toHaveBeenCalled();
		const dialog = document.createElement('div');
		dialog.setAttribute('role', 'dialog');
		document.body.appendChild(dialog);
		fireEvent.keyDown(document.body, { key: 'Escape' });
		expect(onClose).not.toHaveBeenCalled();
		dialog.remove();
		fireEvent.keyDown(document.body, { key: 'Escape' });
		expect(onClose).toHaveBeenCalledTimes(1);
	});
});
