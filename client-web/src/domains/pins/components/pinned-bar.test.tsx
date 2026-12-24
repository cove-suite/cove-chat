import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const state = vi.hoisted(() => ({
	pins: [] as unknown[],
	allowed: false,
	setPin: vi.fn(),
	mobile: false,
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (k: string, o?: Record<string, unknown>) => (o && 'current' in o ? `${k} ${o.current}/${o.total}` : k),
	}),
}));
vi.mock('../hooks/use-pins', () => ({
	usePins: () => ({ data: state.pins }),
	usePinActions: () => ({ allowed: state.allowed, setPin: state.setPin }),
}));
vi.mock('@/domains/emoji/components/emoji', () => ({ EmojiText: ({ text }: { text: string }) => <>{text}</> }));
vi.mock('@/utils/datetime', () => ({ formatClockTime: () => '12:00' }));
vi.mock('@/hooks/useChatSearchDates', () => ({ useChatSearchDates: () => ({ row: () => 'Jan 1' }) }));
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => state.mobile }));
vi.mock('@/components/Avatar', () => ({ Avatar: ({ userId }: { userId: string }) => <span data-testid={`avatar-${userId}`} /> }));

import { PinnedBar } from './pinned-bar';
import type { Channel } from '@/types/api';

const channel = { id: 'c1', name: 'team', members: ['me', 'u2', 'u3'], member_names: { u2: 'Alice' } } as unknown as Channel;

const pin = (id: string, text: string) => ({
	message_id: id,
	pinned_by: 'me',
	pinned_at: '2026-01-01T00:00:00Z',
	message: { id, channel_id: 'c1', sender_id: 'u2', type: 'text', sent_at: '2026-01-01T00:00:00Z', text },
});

describe('PinnedBar', () => {
	beforeEach(() => {
		state.pins = [pin('m3', 'third'), pin('m2', 'second'), pin('m1', 'first')];
		state.allowed = false;
		state.setPin = vi.fn();
		state.mobile = false;
	});

	it('renders nothing without pins', () => {
		state.pins = [];
		const { container } = render(<PinnedBar channel={channel} onJump={vi.fn()} />);
		expect(container).toBeEmptyDOMElement();
	});

	it('shows the newest pin with its counter, jumps to it on tap and cycles to the next older one', () => {
		const onJump = vi.fn();
		render(<PinnedBar channel={channel} onJump={onJump} />);
		expect(screen.getByText('third')).toBeInTheDocument();
		expect(screen.getByText('chat.pins.title_of 3/3')).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: 'chat.pins.jump' }));
		expect(onJump).toHaveBeenLastCalledWith('m3');
		expect(screen.getByText('second')).toBeInTheDocument();
		expect(screen.getByText('chat.pins.title_of 2/3')).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: 'chat.pins.jump' }));
		expect(onJump).toHaveBeenLastCalledWith('m2');
		fireEvent.click(screen.getByRole('button', { name: 'chat.pins.jump' }));
		expect(onJump).toHaveBeenLastCalledWith('m1');
		// Past the oldest it wraps to the newest again.
		expect(screen.getByText('third')).toBeInTheDocument();
		expect(screen.getByText('chat.pins.title_of 3/3')).toBeInTheDocument();
	});

	it('names a message without text by its kind', () => {
		state.pins = [{ ...pin('m1', ''), message: { ...pin('m1', '').message, type: 'voice' } }];
		render(<PinnedBar channel={channel} onJump={vi.fn()} />);
		expect(screen.getByText('chat.pins.kind.voice')).toBeInTheDocument();
	});

	const marks = () => screen.getAllByTestId('pin-mark').map((m) => m.hasAttribute('data-current'));
	const tapBar = () => fireEvent.click(screen.getByRole('button', { name: 'chat.pins.jump' }));
	const openList = () => {
		fireEvent.click(screen.getByRole('button', { name: 'chat.pins.all' }));
		return screen.getByRole('dialog');
	};
	const row = (dialog: HTMLElement, text: string) =>
		Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent?.includes(text))!;

	it('draws one mark per pin, in data order (laid out bottom up), and marks the current one', () => {
		render(<PinnedBar channel={channel} onJump={vi.fn()} />);
		expect(marks()).toEqual([true, false, false]);
		expect(screen.getAllByTestId('pin-mark')[0].parentElement).toHaveClass('flex-col-reverse');
		tapBar();
		expect(marks()).toEqual([false, true, false]);
	});

	it('slides a window of four marks so the current pin stays visible', () => {
		state.pins = [6, 5, 4, 3, 2, 1].map((n) => pin(`m${n}`, `pin ${n}`));
		render(<PinnedBar channel={channel} onJump={vi.fn()} />);
		for (let i = 0; i < 6; i++) {
			expect(screen.getByText(`chat.pins.title_of ${6 - i}/6`)).toBeInTheDocument();
			expect(marks()).toHaveLength(4);
			expect(marks().filter(Boolean)).toHaveLength(1);
			tapBar();
		}
	});

	it('unpins a single pin straight from the bar, only for people who may pin', () => {
		state.pins = [pin('m1', 'only')];
		const { unmount } = render(<PinnedBar channel={channel} onJump={vi.fn()} />);
		expect(screen.getByText('chat.pins.title')).toBeInTheDocument();
		expect(screen.getAllByRole('button')).toHaveLength(1);
		unmount();

		state.allowed = true;
		const onJump = vi.fn();
		render(<PinnedBar channel={channel} onJump={onJump} />);
		expect(screen.queryByRole('button', { name: 'chat.pins.all' })).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'chat.pins.unpin' }));
		expect(state.setPin).toHaveBeenCalledWith('m1', false);
		expect(onJump).not.toHaveBeenCalled();
	});

	it('offers unpin in the list only to people who may pin, without jumping', () => {
		const onJump = vi.fn();
		const { unmount } = render(<PinnedBar channel={channel} onJump={onJump} />);
		openList();
		expect(screen.getAllByTestId('avatar-u2')).toHaveLength(3);
		expect(screen.queryByRole('button', { name: 'chat.pins.unpin' })).toBeNull();
		unmount();

		state.allowed = true;
		render(<PinnedBar channel={channel} onJump={onJump} />);
		const dialog = openList();
		const unpins = screen.getAllByRole('button', { name: 'chat.pins.unpin' });
		expect(unpins).toHaveLength(3);
		expect(dialog.querySelector('button button')).toBeNull();
		fireEvent.click(unpins[1]);
		expect(state.setPin).toHaveBeenCalledWith('m2', false);
		expect(onJump).not.toHaveBeenCalled();
		expect(screen.getByRole('dialog')).toBeInTheDocument();
	});

	it.each([
		['popover', false],
		['bottom sheet', true],
	])('jumps from a row in the %s and closes it', (_name, mobile) => {
		state.mobile = mobile;
		const onJump = vi.fn();
		render(<PinnedBar channel={channel} onJump={onJump} />);
		fireEvent.click(row(openList(), 'first'));
		expect(onJump).toHaveBeenCalledWith('m1');
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('closes the list when the pins are gone and does not reopen it for the next pin', () => {
		const view = render(<PinnedBar channel={channel} onJump={vi.fn()} />);
		openList();
		state.pins = [];
		view.rerender(<PinnedBar channel={{ ...channel }} onJump={vi.fn()} />);
		expect(screen.queryByRole('dialog')).toBeNull();
		state.pins = [pin('m4', 'fourth'), pin('m5', 'fifth')];
		view.rerender(<PinnedBar channel={{ ...channel }} onJump={vi.fn()} />);
		expect(screen.queryByRole('dialog')).toBeNull();
	});
});
