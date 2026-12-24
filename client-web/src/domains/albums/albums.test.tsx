import '@testing-library/jest-dom/vitest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useCallback } from 'react';

import './strings/register';
import { useFileDrop } from '@/domains/messages/hooks/use-file-drop';
import type { Channel, Message } from '@/types/api';

const send = vi.hoisted(() => ({ sendPicked: vi.fn(), retryItem: vi.fn(), localFile: vi.fn(), settle: vi.fn() }));
vi.mock('./send', () => send);
const ws = vi.hoisted(() => ({ wsDeleteMessage: vi.fn() }));
vi.mock('@/ws', () => ({ ...ws, wsSendMessage: vi.fn(), getChannelKey: vi.fn(), decryptMessage: vi.fn(), onWS: vi.fn(() => () => {}), base64ToBytes: vi.fn() }));
vi.mock('@/store/store', () => ({ useAuthStore: (select: (s: unknown) => unknown) => select({ user: { id: 'me' } }) }));
vi.mock('@/domains/emoji/components/rich-input', async () => {
	const { forwardRef } = await import('react');
	return {
		RichInput: forwardRef<HTMLInputElement, { value: string; onValueChange: (v: string) => void; onKeyDown?: (e: React.KeyboardEvent) => void; 'aria-label': string }>((props, ref) => (
			<input
				ref={ref}
				aria-label={props['aria-label']}
				value={props.value}
				onChange={(e) => props.onValueChange(e.target.value)}
				// Like the real one, it keeps Enter for itself.
				onKeyDown={(e) => {
					props.onKeyDown?.(e);
					if (e.key === 'Enter') e.preventDefault();
				}}
			/>
		)),
	};
});
vi.mock('@/components/format-toolbar-lazy', () => ({ FormatBar: () => null }));
vi.mock('@/components/EmojiPicker', () => ({ default: () => <div data-testid="emoji-list" tabIndex={0} /> }));
vi.mock('@/domains/files/utils/file-bytes', () => ({ loadFileBytes: vi.fn(async () => new Uint8Array(1)), saveFileBytes: vi.fn() }));

import { AlbumBody } from './components/album-body';
import { DropAreas } from './components/drop-areas';
import { SendWindow } from './components/send-window';
import { useOutbox } from './store/outbox.store';

const channel = { id: 'c1' } as Channel;
const png = (name: string, size = 1) => new File([new Uint8Array(size)], name, { type: 'image/png' });
const pdf = (name: string) => new File(['x'], name, { type: 'application/pdf' });
const pick = (files: File[]) => act(() => useOutbox.getState().pick('c1', files, false));
const names = () => screen.getAllByRole('group').map((el) => el.getAttribute('aria-label'));
const showWindow = (props: Partial<Parameters<typeof SendWindow>[0]> = {}) =>
	render(<SendWindow channel={channel} onSent={() => {}} canGroup maxMB={1} waiting={false} {...props} />);

beforeAll(() => {
	URL.createObjectURL = vi.fn(() => 'blob:x');
	URL.revokeObjectURL = vi.fn();
	globalThis.ResizeObserver ??= class {
		observe() {}
		unobserve() {}
		disconnect() {}
	};
	// Everything is on screen.
	globalThis.IntersectionObserver = class {
		private readonly seen: IntersectionObserverCallback;
		constructor(seen: IntersectionObserverCallback) {
			this.seen = seen;
		}
		observe() {
			this.seen([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
		}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof IntersectionObserver;
});
beforeEach(() => {
	useOutbox.setState({ batches: [], picked: {}, progress: {} });
	send.sendPicked.mockClear();
	ws.wsDeleteMessage.mockClear();
	localStorage.clear();
});

describe('the send window', () => {
	it('lists what will be sent, lets a file go and the order change', () => {
		showWindow();
		pick([png('a.png'), png('b.png'), png('c.png')]);
		expect(screen.getByText('Send 3 photos')).toBeInTheDocument();
		fireEvent.keyDown(screen.getByRole('group', { name: 'a.png' }), { key: 'ArrowRight', altKey: true });
		expect(names()).toEqual(['b.png', 'a.png', 'c.png']);
		fireEvent.click(screen.getByRole('button', { name: 'Remove c.png' }));
		expect(screen.getByText('Send 2 photos')).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: 'Send' }));
		expect(send.sendPicked.mock.calls[0][0]).toMatchObject({ asOne: true, caption: '' });
		expect(send.sendPicked.mock.calls[0][0].picked.map((p: { file: File }) => p.file.name)).toEqual(['b.png', 'a.png']);
		expect(useOutbox.getState().picked.c1).toBeUndefined();
	});

	it('remembers the switch and hides it for one file', () => {
		showWindow();
		pick([png('a.png')]);
		expect(screen.queryByRole('switch')).not.toBeInTheDocument();
		pick([png('b.png')]);
		fireEvent.click(screen.getByRole('switch'));
		expect(localStorage.getItem('cove.send_as_one')).toBe('0');
		fireEvent.click(screen.getByRole('button', { name: 'Send' }));
		expect(send.sendPicked.mock.calls[0][0].asOne).toBe(false);
	});

	it('has no switch on a server without groups', () => {
		showWindow({ canGroup: false });
		pick([png('a.png'), png('b.png')]);
		expect(screen.queryByRole('switch')).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: 'Send' }));
		expect(send.sendPicked.mock.calls[0][0].asOne).toBe(false);
	});

	it('takes more than ten, and names the files that are too large', () => {
		showWindow();
		pick([...Array.from({ length: 12 }, (_, i) => pdf(`${i}.pdf`)), png('huge.png', 2 * 1024 * 1024)]);
		expect(screen.getByText('Send 12 files')).toBeInTheDocument();
		expect(screen.getByRole('alert')).toHaveTextContent('huge.png');
		fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
		expect(send.sendPicked.mock.calls[0][0].picked).toHaveLength(12);
	});

	it('takes no keys from the emoji list, which is drawn outside the window', async () => {
		showWindow();
		pick([png('a.png')]);
		fireEvent.click(screen.getByRole('button', { name: 'Add emoji' }));
		const inside = await screen.findByTestId('emoji-list');
		fireEvent.keyDown(inside, { key: 'Enter' });
		expect(send.sendPicked).not.toHaveBeenCalled();
	});

	it('closes on Escape without sending', () => {
		showWindow();
		pick([png('a.png')]);
		fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
		expect(useOutbox.getState().picked.c1).toBeUndefined();
		expect(send.sendPicked).not.toHaveBeenCalled();
	});
});

describe('dropping files', () => {
	function Chat({ kind, onFiles }: { kind?: boolean; onFiles: (files: File[], asDocument: boolean) => void }) {
		const drop = useFileDrop(useCallback(onFiles, [onFiles]));
		return (kind ?? drop.isDragging) ? <DropAreas kind={drop.kind} /> : null;
	}
	const drag = (type: string) => ({ types: ['Files'], items: [{ kind: 'file', type }], files: [new File(['x'], 'f', { type })] });
	const over = (type: string) => fireEvent.dragOver(window, { dataTransfer: drag(type) });

	it('offers two areas for pictures and videos, one otherwise', () => {
		const view = render(<Chat onFiles={() => {}} />);
		over('image/png');
		expect(screen.getByText('Send as photos')).toBeInTheDocument();
		expect(screen.getByText('Original size and quality')).toBeInTheDocument();
		view.unmount();
		render(<Chat onFiles={() => {}} />);
		over('application/pdf');
		expect(screen.getByText('Send files')).toBeInTheDocument();
		expect(screen.queryByText('Send as photos')).not.toBeInTheDocument();
	});

	it('sends as files only when let go on that area', () => {
		const onFiles = vi.fn();
		render(<Chat onFiles={onFiles} />);
		over('image/png');
		const zone = document.querySelector('[data-drop-zone="doc"]')!;
		zone.getBoundingClientRect = () => ({ left: 0, right: 100, top: 100, bottom: 200 }) as DOMRect;
		const drop = (y: number) => {
			over('image/png');
			const el = document.querySelector('[data-drop-zone="doc"]')!;
			el.getBoundingClientRect = zone.getBoundingClientRect;
			const event = new MouseEvent('drop', { bubbles: true, cancelable: true, clientX: 50, clientY: y });
			Object.defineProperty(event, 'dataTransfer', { value: drag('image/png') });
			act(() => void document.body.dispatchEvent(event));
		};
		drop(150);
		drop(500);
		expect(onFiles.mock.calls.map((c) => c[1])).toEqual([true, false]);
	});

	it('takes a drop while a popover is open', () => {
		render(
			<>
				<div data-radix-popper-content-wrapper="">
					<div role="dialog" data-state="open" />
				</div>
				<Chat onFiles={() => {}} />
			</>,
		);
		over('image/png');
		expect(screen.getByTestId('drop-areas')).toBeInTheDocument();
	});

	it('keeps out of the way while another dialog is open', () => {
		render(
			<>
				<div role="dialog" data-state="open" />
				<Chat onFiles={() => {}} />
			</>,
		);
		over('image/png');
		expect(screen.queryByTestId('drop-areas')).not.toBeInTheDocument();
	});
});

const message = (pos: number, extra: Record<string, unknown> = {}) =>
	({
		id: `m${pos}`,
		channel_id: 'c1',
		sender_id: 'me',
		type: 'file',
		ciphertext: '',
		nonce: '',
		sent_at: '2026-01-01T10:00:00Z',
		group_id: 'group-12345',
		group_pos: pos,
		group_size: 3,
		text: JSON.stringify({ file_id: `f${pos}`, name: `${pos}.png`, mime: 'image/png', size: 1, nonce: 'n', width: 4, height: 3, ...extra }),
	}) as Message & { text?: string };

describe('the message', () => {
	const parts = [message(0, { caption: 'Trip' }), message(1), message(2)];
	const show = () => render(<AlbumBody msg={parts[0]} parts={parts} channel={channel} renderCaption={(t) => t} onForward={vi.fn()} canDelete />);

	it('shows one grid with its caption', () => {
		show();
		expect(screen.getByTestId('album-grid')).toHaveTextContent('Trip');
		expect(screen.getAllByRole('button', { name: /^Open / })).toHaveLength(3);
	});

	it('opens the viewer at the picture, goes through the group in order and deletes one file alone', async () => {
		show();
		fireEvent.click(screen.getByRole('button', { name: 'Open 1.png' }));
		const title = () => screen.getByRole('heading').textContent;
		expect(title()).toBe('1.png');
		fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowRight' });
		await waitFor(() => expect(title()).toBe('2.png'));
		fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowLeft' });
		fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowLeft' });
		await waitFor(() => expect(title()).toBe('0.png'));
		fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
		expect(screen.getByText('Delete this file?')).toBeInTheDocument();
		fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!);
		expect(ws.wsDeleteMessage).toHaveBeenCalledWith('c1', 'm0');
	});

	it('shows documents as rows, with the failed one offering a retry', () => {
		useOutbox.getState().add({
			id: 'b1',
			channelId: 'c1',
			groupId: 'group-12345',
			createdAt: '2026-01-01T10:00:00Z',
			items: [{ id: 'i1', file: pdf('notes.pdf'), asDocument: false, pos: 1, status: 'failed' }],
		});
		const doc = message(0, { mime: 'application/pdf', name: 'plan.pdf' });
		render(<AlbumBody msg={doc} batchId="b1" channel={channel} renderCaption={(t) => t} canDelete />);
		expect(screen.getByRole('button', { name: 'Download plan.pdf' })).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: /Could not send notes.pdf/ }));
		expect(send.retryItem).toHaveBeenCalledWith('b1', 'i1');
	});
});
