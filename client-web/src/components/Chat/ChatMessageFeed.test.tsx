import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
	initReactI18next: { type: '3rdParty', init: () => {} },
	useTranslation: () => ({ t: (k: string, o?: { name?: string }) => (o?.name ? `${k}:${o.name}` : k) }),
}));
// jsdom has no layout, so the virtualizer is replaced by one that "renders" every row.
vi.mock('@tanstack/react-virtual', () => ({
	useVirtualizer: (opts: { count: number }) => ({
		getVirtualItems: () =>
			Array.from({ length: opts.count }, (_, index) => ({ index, key: index, start: 0, end: 0, size: 0 })),
		getTotalSize: () => 0,
		measureElement: () => {},
		measurementsCache: Array.from({ length: opts.count }, (_, index) => ({ start: index * 80, end: index * 80 + 80 })),
		scrollOffset: 0,
		scrollRect: { height: 0 },
		getOffsetForIndex: () => [0, 'center'],
		scrollToIndex: () => {},
		scrollToOffset: () => {},
		options: {},
	}),
}));
vi.mock('./MessageItem', () => ({ MessageItem: () => null }));
vi.mock('@/domains/messages/hooks/use-seen-reads', () => ({ useSeenReads: () => {} }));
vi.mock('@/domains/messages/hooks/use-row-channel', () => ({ useRowChannel: (c: unknown) => c }));
vi.mock('@/components/doodles', () => ({
	DmStartDoodle: () => <div data-testid="dm-doodle" />,
	ChatStartDoodle: () => <div data-testid="group-doodle" />,
}));
vi.mock('@/store/seenStore', () => ({ useSeenStore: (sel: (s: { reads: object }) => unknown) => sel({ reads: {} }) }));
vi.mock('@/store/store', () => {
	const auth = { user: { id: 'me', send_read_receipts: true } };
	const app = { messageLayout: 'bubbles' };
	const chan = { unreadAnchor: null };
	return {
		useAuthStore: (sel: (s: typeof auth) => unknown) => sel(auth),
		useAppStore: (sel: (s: typeof app) => unknown) => sel(app),
		useChannelStore: (sel: (s: typeof chan) => unknown) => sel(chan),
		getChannelDisplayName: (c: { name?: string }) => c.name || 'Alex',
	};
});

import { ChatMessageFeed } from './ChatMessageFeed';

const dm = { id: 'd1', name: '', kind: 'direct', members: ['me', 'alex'] } as never;
const group = { id: 'g1', name: 'Team', kind: 'group', members: ['me', 'a', 'b'] } as never;

describe('ChatMessageFeed empty chat', () => {
	it('shows the direct message start block once history has loaded', () => {
		render(<ChatMessageFeed messages={[]} channel={dm} historyLoaded />);
		expect(screen.getByTestId('dm-doodle')).toBeTruthy();
		expect(screen.getByText('chat.start_dm:Alex')).toBeTruthy();
	});

	it('shows the group start block for an empty group', () => {
		render(<ChatMessageFeed messages={[]} channel={group} historyLoaded />);
		expect(screen.getByTestId('group-doodle')).toBeTruthy();
		expect(screen.getByText('chat.start_channel:Team')).toBeTruthy();
	});

	it('shows no start block while the first page is loading', () => {
		render(<ChatMessageFeed messages={[]} channel={dm} historyLoaded={false} />);
		expect(screen.queryByTestId('dm-doodle')).toBeNull();
		expect(screen.queryByText('chat.start_dm:Alex')).toBeNull();
	});
});

describe('ChatMessageFeed reading place', () => {
	const at = (n: number) => ({ id: `m${n}`, sender_id: 'a', sent_at: new Date(2026, 0, 1, 12, n).toISOString() });
	const feedAt = (scrollTop: number, before: number[], after: number[]) => {
		const list = (ids: number[]) => ids.map(at) as never;
		const { container, rerender } = render(<ChatMessageFeed messages={list(before)} channel={group} historyLoaded />);
		const feed = container.querySelector('#messages-feed') as HTMLElement;
		feed.scrollTop = scrollTop;
		rerender(<ChatMessageFeed messages={list(after)} channel={group} historyLoaded />);
		return feed.scrollTop;
	};

	it('scrolls by the height of new messages while the user reads older ones', () => {
		expect(feedAt(-1000, [2, 1], [4, 3, 2, 1])).toBe(-1160);
	});

	it('follows new messages at the bottom', () => {
		expect(feedAt(0, [2, 1], [3, 2, 1])).toBe(0);
	});

	it('shows what the user has just written, also from further up', () => {
		const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
		const wrote = (sender: string) => {
			const { container, rerender, unmount } = render(<ChatMessageFeed messages={[at(1)] as never} channel={group} historyLoaded />);
			const feed = container.querySelector('#messages-feed') as HTMLElement;
			feed.scrollTop = -1000;
			rerender(<ChatMessageFeed messages={[{ ...at(2), sender_id: sender }, at(1)] as never} channel={group} historyLoaded />);
			const top = feed.scrollTop;
			unmount();
			return top;
		};
		expect(wrote('me')).toBe(0);
		expect(wrote('a')).toBe(-1080);
		// Written on another device.
		focus.mockReturnValue(false);
		expect(wrote('me')).toBe(-1080);
		focus.mockRestore();
	});

	it('goes to the newest message when one arrives during the jump to latest, unless the user scrolls', () => {
		Element.prototype.scrollTo = vi.fn() as never;
		const jump = (wheel: boolean) => {
			const { container, rerender, unmount } = render(<ChatMessageFeed messages={[at(1)] as never} channel={group} historyLoaded />);
			const feed = container.querySelector('#messages-feed') as HTMLElement;
			feed.scrollTop = -1000;
			fireEvent.click(screen.getByLabelText('chat.scroll_latest'));
			if (wheel) fireEvent.wheel(feed);
			rerender(<ChatMessageFeed messages={[at(2), at(1)] as never} channel={group} historyLoaded />);
			const top = feed.scrollTop;
			unmount();
			return top;
		};
		expect(jump(false)).toBe(0);
		expect(jump(true)).toBe(-1080);
	});

	it('does not move when older history is loaded', () => {
		expect(feedAt(-1000, [3, 2], [3, 2, 1])).toBe(-1000);
	});
});

describe('ChatMessageFeed jump to a message', () => {
	it('does not say the message is gone before the chat has loaded', () => {
		Element.prototype.scrollTo = vi.fn() as never;
		const done = vi.fn();
		const feed = (loaded: boolean, messages: unknown[]) => (
			<ChatMessageFeed
				messages={messages as never}
				channel={group}
				historyLoaded={loaded}
				historyFresh={loaded}
				jumpTo={{ id: 'm1', n: 1 }}
				onJumpDone={done}
			/>
		);
		const { rerender } = render(feed(false, []));
		expect(done).not.toHaveBeenCalled();
		rerender(feed(true, [{ id: 'm1', sender_id: 'a', sent_at: new Date(2026, 0, 1).toISOString() }]));
		expect(done).toHaveBeenCalledWith(true);
	});

	it('waits for the server while only the kept copy is shown', () => {
		const done = vi.fn();
		const feed = (busy: boolean) => (
			<ChatMessageFeed messages={[]} channel={group} historyLoaded historyFresh isFetching={busy} jumpTo={{ id: 'm1', n: 1 }} onJumpDone={done} />
		);
		const { rerender } = render(feed(true));
		expect(done).not.toHaveBeenCalled();
		rerender(feed(false));
		expect(done).toHaveBeenCalledWith(false);
	});

	it('says so when a loaded chat does not have it', () => {
		const done = vi.fn();
		render(<ChatMessageFeed messages={[]} channel={group} historyLoaded historyFresh jumpTo={{ id: 'm1', n: 1 }} onJumpDone={done} />);
		expect(done).toHaveBeenCalledWith(false);
	});
});
