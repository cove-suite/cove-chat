import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';

const wsSetReaction = vi.hoisted(() => vi.fn());
vi.mock('@/ws', () => ({ wsEditMessage: vi.fn(), wsDeleteMessage: vi.fn(), wsSetReaction }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
const media = vi.hoisted(() => ({ mobile: false }));
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => media.mobile }));
// Records how the popovers are placed: jsdom has no layout, so the edge clamping is the popover's collision settings.
const popover = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock('@cove-suite/ui', async (load) => {
	const ui = await load<typeof import('@cove-suite/ui')>();
	const { createElement, forwardRef } = await import('react');
	return {
		...ui,
		PopoverContent: forwardRef<HTMLDivElement, Record<string, unknown>>((props, ref) => {
			popover.props = props;
			return createElement(ui.PopoverContent, { ...props, ref });
		}),
	};
});
vi.mock('../Avatar', () => ({ Avatar: () => null }));
vi.mock('./FileBubble', () => ({ FileBubble: () => null }));
vi.mock('./VideoMessageBubble', () => ({ VideoMessageBubble: () => null }));
vi.mock('./JoinPreview', () => ({
	JoinPreview: ({ inviteCode, underText }: { inviteCode: string; underText?: boolean }) => (
		<div data-testid="invite-stub" data-code={inviteCode} data-under-text={String(!!underText)} />
	),
}));
vi.mock('@/domains/bots/components/bot-message', () => ({ BotMessage: () => null }));
vi.mock('@/domains/reminders/lazy', () => ({ Reminders: () => null }));
vi.mock('../ConfirmModal', () => ({ ConfirmModal: () => null }));
vi.mock('@/domains/reports/components/report-dialog', () => ({ ReportDialog: () => null }));
const lookup = vi.hoisted(() => vi.fn());
const federationLookup = vi.hoisted(() => vi.fn());
vi.mock('@/domains/users/api/lookup.api', () => ({
	apiLookupUser: lookup,
	lookupKeys: { username: (n: string) => ['users', 'lookup', n.toLowerCase()] },
}));
vi.mock('@/domains/federation/api/federation.api', () => ({ apiFederationLookup: federationLookup }));
vi.mock('../UserProfileModal', () => ({
	UserProfileModal: ({ userId, notFound }: { userId: string | null; notFound?: boolean }) => (
		<div data-testid="profile-modal">{notFound ? 'not-found' : userId}</div>
	),
}));
// The emoji renderer needs React Query and the API client; these tests only cover message behaviour.
vi.mock('@/domains/emoji/components/emoji', () => ({
	EmojiText: ({ text }: { text: string }) => <>{text}</>,
	Emoji: ({ char }: { char: string }) => <>{char}</>,
}));
vi.mock('@/domains/messages/hooks/use-save-message', () => ({ useSaveMessage: () => ({ canSave: () => false, save: vi.fn() }) }));
vi.mock('@/domains/pins/hooks/use-pins', () => ({
	usePinActions: () => ({ allowed: false, setPin: vi.fn() }),
	useIsPinned: () => false,
}));
vi.mock('@/domains/messages/components/link-preview-card', () => ({ LinkPreviewCard: () => null, FetchedLinkPreviewCard: () => null }));
vi.mock('@/domains/stickers/components/sticker-message', () => ({ StickerMessage: () => null }));
vi.mock('@/domains/stickers/components/pack-share-card', () => ({ PackShareCard: () => null }));
vi.mock('@/domains/emoji/components/big-emoji', () => ({ BigEmoji: () => null }));
vi.mock('@/domains/emoji/hooks/use-emoji-message-class', () => ({ useEmojiMessageClass: () => ({ kind: 'normal' }) }));
vi.mock('@/store/store', () => ({
	useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'me', username: 'me' } }),
}));

import { MessageItem } from './MessageItem';
import { useQuickBarStore } from '@/domains/reactions/store/quick-bar.store';

// Mentions and names resolve through React Query, so every render sits in a provider.
const render = (ui: ReactElement) =>
	rtlRender(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
import type { Channel, Message } from '@/types/api';

const channel = {
	id: 'c1',
	name: 'general',
	members: ['me', 'u2'],
	member_names: { me: 'me', u2: 'Alice' },
} as unknown as Channel;

const msg = (text: string) =>
	({ id: 'm1', channel_id: 'c1', sender_id: 'u2', type: 'text', sent_at: new Date().toISOString(), text }) as Message & { text: string };

const renderItem = (text: string) =>
	render(<MessageItem msg={msg(text)} channel={channel} grouped={false} formatTime={() => '12:00'} />);

describe('MessageItem', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
	});
	afterEach(() => vi.useRealTimers());

	it('opens the profile of a mentioned member when the mention is clicked', () => {
		renderItem('hi @alice there');
		expect(screen.queryByTestId('profile-modal')).toBeNull();
		fireEvent.click(screen.getByText('@alice'));
		expect(screen.getByTestId('profile-modal')).toHaveTextContent('u2');
	});

	describe('clickable names', () => {
		beforeEach(() => {
			vi.useRealTimers();
			lookup.mockReset();
			federationLookup.mockReset();
		});

		it('looks up a mentioned user who is not in the chat and opens the profile', async () => {
			lookup.mockResolvedValue({ id: 'u9', username: 'weatherbot' });
			renderItem('ask @weatherbot please');
			fireEvent.click(screen.getByText('@weatherbot'));
			await waitFor(() => expect(screen.getByTestId('profile-modal')).toHaveTextContent('u9'));
			expect(lookup).toHaveBeenCalledWith('weatherbot');
		});

		it('shows the not-found state when the name cannot be resolved', async () => {
			lookup.mockRejectedValue(new Error('not found'));
			renderItem('hi @ghost');
			fireEvent.click(screen.getByText('@ghost'));
			await waitFor(() => expect(screen.getByTestId('profile-modal')).toHaveTextContent('not-found'));
		});

		it('does not look up a chat member, @everyone or @here', () => {
			renderItem('hi @alice @everyone @here');
			fireEvent.click(screen.getByText('@alice'));
			expect(screen.getByTestId('profile-modal')).toHaveTextContent('u2');
			fireEvent.click(screen.getByText('@everyone'));
			fireEvent.click(screen.getByText('@here'));
			expect(lookup).not.toHaveBeenCalled();
			expect(federationLookup).not.toHaveBeenCalled();
		});

		it('opens the sender profile from the name, including people who left the chat', () => {
			render(<MessageItem msg={{ ...msg('hello'), sender_id: 'gone' }} channel={channel} grouped={false} formatTime={() => '12:00'} />);
			fireEvent.click(screen.getByText('gone'));
			expect(screen.getByTestId('profile-modal')).toHaveTextContent('gone');
		});
	});

	describe('message menu', () => {
		const onReply = vi.fn();
		const onForward = vi.fn();
		const open = (text = 'plain message') => {
			render(<MessageItem msg={msg(text)} channel={channel} grouped={false} formatTime={() => '12:00'} onReply={onReply} onForward={onForward} />);
			const row = document.querySelector<HTMLElement>('[data-message-row]')!;
			fireEvent.contextMenu(row, { clientX: 10, clientY: 10 });
			return row;
		};
		beforeEach(() => {
			vi.useRealTimers();
			onReply.mockClear();
			onForward.mockClear();
		});

		it('has no hover toolbar, only one subtle more button', () => {
			renderItem('hello');
			expect(screen.queryByTitle('chat.action_reply')).toBeNull();
			expect(screen.queryByRole('toolbar')).toBeNull();
			expect(screen.queryByRole('button', { name: 'chat.menu.react_with' })).toBeNull();
			expect(screen.getAllByRole('button', { name: 'chat.menu.more' })).toHaveLength(1);
		});

		it('opens on right-click with a labelled menu, a quick reaction strip and the actions', async () => {
			open();
			const menu = await screen.findByRole('menu', { name: 'chat.menu.label' });
			expect(menu).toBeInTheDocument();
			expect(screen.getByRole('group', { name: 'chat.menu.quick_reactions' })).toBeInTheDocument();
			expect(screen.getAllByRole('menuitem', { name: 'chat.menu.react_with' }).length).toBe(6);
			for (const label of ['chat.action_reply', 'chat.menu.forward', 'chat.menu.copy', 'chat.action_select']) {
				expect(screen.getByRole('menuitem', { name: label })).toBeInTheDocument();
			}
			// Someone else's message: no edit or delete.
			expect(screen.queryByRole('menuitem', { name: 'chat.action_delete' })).toBeNull();
		});

		it('runs reply and closes', async () => {
			open();
			fireEvent.click(await screen.findByRole('menuitem', { name: 'chat.action_reply' }));
			expect(onReply).toHaveBeenCalledTimes(1);
			await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
		});

		it('picks a quick reaction', async () => {
			wsSetReaction.mockClear();
			open();
			const items = await screen.findAllByRole('menuitem', { name: 'chat.menu.react_with' });
			fireEvent.click(items[0]);
			expect(wsSetReaction).toHaveBeenLastCalledWith('c1', 'm1', '👍', true);
		});

		it('marks my current reaction in the strip, and picking another replaces it (add, no remove)', async () => {
			wsSetReaction.mockClear();
			render(
				<MessageItem
					msg={{ ...msg('hello'), reactions: [{ emoji: '❤️', count: 1, me: true, user_ids: ['me'] }] }}
					channel={channel}
					grouped={false}
					formatTime={() => '12:00'}
				/>,
			);
			fireEvent.contextMenu(document.querySelector('[data-message-row]')!);
			const items = await screen.findAllByRole('menuitem', { name: 'chat.menu.react_with' });
			expect(items.filter((i) => i.getAttribute('aria-current') === 'true')).toHaveLength(1);
			fireEvent.click(items[0]);
			expect(wsSetReaction).toHaveBeenLastCalledWith('c1', 'm1', '👍', true);
		});

		it('copies the message text', async () => {
			open('plain message');
			fireEvent.click(await screen.findByRole('menuitem', { name: 'chat.menu.copy' }));
			await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('plain message'));
		});

		it('offers to copy just the link when a link was right-clicked', async () => {
			render(<MessageItem msg={msg('see https://example.com/x now')} channel={channel} grouped={false} formatTime={() => '12:00'} />);
			fireEvent.contextMenu(screen.getByText('https://example.com/x'));
			fireEvent.click(await screen.findByRole('menuitem', { name: 'chat.menu.copy_link' }));
			await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('https://example.com/x'));
		});

		it('opens from the keyboard with the Menu key and with Shift+F10, and closes on Escape', async () => {
			render(<MessageItem msg={msg('hi')} channel={channel} grouped={false} formatTime={() => '12:00'} onReply={onReply} />);
			const row = document.querySelector<HTMLElement>('[data-message-row]')!;
			row.focus();
			fireEvent.keyDown(row, { key: 'ContextMenu' });
			expect(await screen.findByRole('menu')).toBeInTheDocument();
			fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
			await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
			fireEvent.keyDown(row, { key: 'F10', shiftKey: true });
			expect(await screen.findByRole('menu')).toBeInTheDocument();
		});

		it('moves through the items with the arrow keys', async () => {
			open();
			const menu = await screen.findByRole('menu');
			fireEvent.keyDown(menu, { key: 'ArrowDown' });
			await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true));
		});

		it('moves along the quick strip with the left and right arrows', async () => {
			open();
			const items = await screen.findAllByRole('menuitem', { name: 'chat.menu.react_with' });
			items[0].focus();
			fireEvent.keyDown(items[0], { key: 'ArrowRight' });
			expect(document.activeElement).toBe(items[1]);
			fireEvent.keyDown(items[1], { key: 'ArrowLeft' });
			expect(document.activeElement).toBe(items[0]);
		});

		it('does not open for a message that is still sending', () => {
			render(<MessageItem msg={{ ...msg('hi'), pending: 'sending' } as Message & { text: string }} channel={channel} grouped={false} formatTime={() => '12:00'} />);
			fireEvent.contextMenu(document.querySelector('[data-message-row]')!);
			expect(screen.queryByRole('menu')).toBeNull();
		});
	});

	it('renders a message from the Cove account as a document, with real lists', () => {
		const cove = { ...channel, member_system: { u2: true } } as unknown as Channel;
		render(<MessageItem msg={msg('What\'s new:\n\n- first\n- second')} channel={cove} grouped={false} formatTime={() => '12:00'} />);
		// The lines become list items instead of literal "- " runs.
		expect(screen.getAllByRole('listitem')).toHaveLength(2);
	});

	it('keeps a person\'s typed list markers as typed', () => {
		renderItem('- not a list');
		expect(screen.queryByRole('listitem')).toBeNull();
		expect(screen.getByText(/- not a list/)).toBeTruthy();
	});

	it('shows the delivery tick at the end of the text line, not as a row below', () => {
		const fed = { ...channel, federated_domain: 'b.fed.test' } as unknown as Channel;
		const own = { ...msg('hello there'), sender_id: 'me', delivery: 'delivered' } as Message & { delivery: string };
		const { container } = render(<MessageItem msg={own} channel={fed} grouped={false} formatTime={() => '12:00'} />);
		// Floated inside the text flow, so it sits at the end of the last line.
		expect(container.querySelector('span.float-end svg')).toBeTruthy();
		// And it is inside the message text container, not a sibling row under it.
		expect(container.querySelector('div[data-selectable] span.float-end')).toBeTruthy();
	});
	it('isolates the time as left-to-right, so "07:01 PM" is not reversed in an RTL page', () => {
		const { container } = render(<MessageItem msg={msg('hi')} channel={channel} grouped={false} formatTime={() => '07:01 PM'} />);
		const time = screen.getByText('07:01 PM');
		expect(time.tagName).toBe('BDI');
		expect(time).toHaveAttribute('dir', 'ltr');
		expect(container.contains(time)).toBe(true);
	});

	it('isolates the hover time of a grouped message too', () => {
		render(<MessageItem msg={msg('hi')} channel={channel} grouped formatTime={() => '07:01 PM'} />);
		expect(screen.getByText('07:01 PM')).toHaveAttribute('dir', 'ltr');
	});

	describe('Saved Messages', () => {
		const saved = { ...channel, kind: 'saved' } as unknown as Channel;
		const attributed = '↪ Saved from #general · 2026-12-06\nDocs are at the link';

		it('shows the attribution line as a quiet header and the saved text below it', () => {
			render(<MessageItem msg={msg(attributed)} channel={saved} grouped={false} formatTime={() => '12:00'} />);
			expect(screen.getByTestId('saved-attribution')).toHaveTextContent('Saved from #general · 2026-12-06');
			expect(screen.getByTestId('saved-attribution')).not.toHaveTextContent('↪');
			expect(screen.getByText('Docs are at the link')).toBeInTheDocument();
		});

		it('leaves the same text alone outside Saved Messages', () => {
			render(<MessageItem msg={msg(attributed)} channel={channel} grouped={false} formatTime={() => '12:00'} />);
			expect(screen.queryByTestId('saved-attribution')).toBeNull();
		});
	});

	describe('reactions', () => {
		const withReactions = (reactions: Message['reactions']) =>
			render(<MessageItem msg={{ ...msg('hello'), reactions }} channel={channel} grouped={false} formatTime={() => '12:00'} />);

		beforeEach(() => wsSetReaction.mockClear());

		it('shows a chip per emoji with its count, highlighted when I reacted', () => {
			withReactions([
				{ emoji: '👍', count: 2, me: true, user_ids: ['me', 'u2'] },
				{ emoji: '🔥', count: 1, me: false, user_ids: ['u2'] },
			]);
			const mine = screen.getByRole('button', { name: 'chat.reactions.chip_label' , pressed: true });
			expect(mine).toHaveTextContent('2');
			expect(screen.getAllByRole('button', { name: 'chat.reactions.chip_label', pressed: false })).toHaveLength(1);
		});

		it('clicking a chip I reacted with removes it, and one I did not adds it', () => {
			withReactions([
				{ emoji: '👍', count: 2, me: true, user_ids: ['me', 'u2'] },
				{ emoji: '🔥', count: 1, me: false, user_ids: ['u2'] },
			]);
			const [mine, other] = [
				screen.getByRole('button', { name: 'chat.reactions.chip_label', pressed: true }),
				screen.getByRole('button', { name: 'chat.reactions.chip_label', pressed: false }),
			];
			fireEvent.click(mine);
			expect(wsSetReaction).toHaveBeenLastCalledWith('c1', 'm1', '👍', false);
			fireEvent.click(other);
			expect(wsSetReaction).toHaveBeenLastCalledWith('c1', 'm1', '🔥', true);
		});

		it('clicking a chip while I hold another reaction sends an add (the server replaces mine)', () => {
			wsSetReaction.mockClear();
			withReactions([
				{ emoji: '👍', count: 1, me: true, user_ids: ['me'] },
				{ emoji: '🔥', count: 3, me: false, user_ids: ['u2'] },
			]);
			fireEvent.click(screen.getByText('3').closest('button')!);
			expect(wsSetReaction).toHaveBeenCalledTimes(1);
			expect(wsSetReaction).toHaveBeenLastCalledWith('c1', 'm1', '🔥', true);
		});

		it('shows no chips for a message without reactions', () => {
			withReactions(undefined);
			expect(screen.queryByRole('group', { name: 'chat.reactions.title' })).toBeNull();
		});
	});

	describe('seen in the menu', () => {
		beforeEach(() => vi.useRealTimers());
		const group = { ...channel, kind: 'group', members: ['me', 'u2', 'u3'], member_names: { me: 'me', u2: 'Alice', u3: 'Bob' } } as unknown as Channel;
		const seen = { seenBy: [{ userId: 'u2', at: Date.now() }, { userId: 'u3', at: Date.now() }] };
		const row = () => fireEvent.contextMenu(document.querySelector('[data-message-row]')!);

		it('puts "Seen by" in the menu of an own message and no row under the bubble', async () => {
			render(<MessageItem msg={{ ...msg('hi'), sender_id: 'me' }} channel={group} grouped={false} formatTime={() => '12:00'} seen={seen} />);
			expect(screen.queryByTestId('seen-summary')).toBeNull();
			row();
			expect((await screen.findByTestId('menu-seen')).textContent).toContain('seen.seen_by_names');
		});

		it('has no seen row on a message from somebody else or without receipts', async () => {
			render(<MessageItem msg={msg('hi')} channel={group} grouped={false} formatTime={() => '12:00'} seen={seen} />);
			row();
			await screen.findByTestId('message-menu');
			expect(screen.queryByTestId('menu-seen')).toBeNull();
		});

		it('has no seen row where receipts do not exist', async () => {
			render(<MessageItem msg={{ ...msg('hi'), sender_id: 'me' }} channel={group} grouped={false} formatTime={() => '12:00'} />);
			row();
			await screen.findByTestId('message-menu');
			expect(screen.queryByTestId('menu-seen')).toBeNull();
		});
	});

	describe('quick reaction bar', () => {
		const item = (id: string, text: string, extra: Partial<Parameters<typeof MessageItem>[0]> = {}) => (
			<MessageItem key={id} msg={{ ...msg(text), id }} channel={channel} grouped={false} formatTime={() => '12:00'} {...extra} />
		);
		/** A real press and release on an element, at a viewport point. */
		const click = (el: Element, x = 40, y = 50, init: Record<string, unknown> = {}) => {
			fireEvent.pointerDown(el, { clientX: x, clientY: y, button: 0, pointerType: 'mouse', ...init });
			fireEvent.pointerUp(el, { clientX: x, clientY: y, button: 0, pointerType: 'mouse', ...init });
			fireEvent.click(el, { clientX: x, clientY: y, detail: 1 });
		};
		const bar = () => screen.queryByRole('toolbar', { name: 'chat.menu.quick_reactions' });
		const anchor = () => document.querySelector<HTMLElement>('body > span[aria-hidden].fixed')!;
		beforeEach(() => {
			vi.useRealTimers();
			media.mobile = false;
			useQuickBarStore.setState({ bar: null });
			wsSetReaction.mockClear();
			window.getSelection()?.removeAllRanges();
		});

		it('opens at the clicked point, with six reactions and more', () => {
			render(item('m1', 'hello there'));
			expect(bar()).toBeNull();
			click(screen.getByText('hello there'), 123, 234);
			expect(bar()).toBeInTheDocument();
			expect(screen.getAllByRole('button', { name: 'chat.menu.react_with' })).toHaveLength(6);
			expect(anchor().style.left).toBe('123px');
			expect(anchor().style.top).toBe('234px');
		});

		it('is centred above the point and kept 8px inside the message feed', () => {
			render(<div style={{ overflowY: 'auto' }} data-testid="feed">{item('m1', 'hello there')}</div>);
			click(screen.getByText('hello there'));
			expect(popover.props).toMatchObject({ side: 'top', align: 'center', sideOffset: 8, collisionPadding: 8 });
			expect(popover.props?.collisionBoundary).toBe(screen.getByTestId('feed'));
		});

		it('leaves focus and the draft in the composer', () => {
			render(<><textarea defaultValue="draft" />{item('m1', 'hello there')}</>);
			const box = screen.getByRole('textbox');
			box.focus();
			const text = screen.getByText('hello there');
			fireEvent.pointerDown(text, { button: 0, pointerType: 'mouse' });
			box.blur();
			fireEvent.click(text, { detail: 1 });
			expect(bar()).toBeInTheDocument();
			expect(box).toHaveFocus();
			expect(box).toHaveValue('draft');
		});

		it('puts the caret back where it was in an editable composer', () => {
			render(<><div contentEditable suppressContentEditableWarning tabIndex={0} data-testid="editor">draft</div>{item('m1', 'hello there')}</>);
			const editor = screen.getByTestId('editor');
			// jsdom does not compute isContentEditable.
			Object.defineProperty(editor, 'isContentEditable', { value: true });
			editor.focus();
			window.getSelection()!.collapse(editor.firstChild, 5);
			const text = screen.getByText('hello there');
			fireEvent.pointerDown(text, { button: 0, pointerType: 'mouse' });
			editor.blur();
			window.getSelection()!.collapse(text, 0);
			fireEvent.click(text, { detail: 1 });
			expect(editor).toHaveFocus();
			expect(window.getSelection()!.anchorNode).toBe(editor.firstChild);
			expect(window.getSelection()!.anchorOffset).toBe(5);
		});

		it('does not open on links, mentions, names or code copy buttons', () => {
			render(item('m1', 'see https://example.org and @alice\n```\ncode\n```'));
			click(screen.getByRole('link'));
			click(screen.getByText('@alice'));
			click(screen.getByText('Alice', { selector: 'span[role="button"]' }));
			for (const b of screen.getAllByRole('button').filter((b) => b.closest('pre, [data-bubble]'))) click(b);
			expect(bar()).toBeNull();
		});

		it('does not open on the empty chat beside a bubble', () => {
			render(item('m1', 'hello', { layout: 'bubbles' }));
			click(document.querySelector('[data-message-row]')!);
			expect(bar()).toBeNull();
			click(screen.getByText('hello'));
			expect(bar()).toBeInTheDocument();
		});

		it('does not open after a drag, with text selected, or by touch', () => {
			render(item('m1', 'hello there'));
			const text = screen.getByText('hello there');
			fireEvent.pointerDown(text, { clientX: 10, clientY: 10, button: 0, pointerType: 'mouse' });
			fireEvent.click(text, { clientX: 60, clientY: 10, detail: 1 });
			click(text, 10, 10, { pointerType: 'touch' });
			const range = document.createRange();
			range.selectNodeContents(text);
			window.getSelection()!.addRange(range);
			click(text);
			expect(bar()).toBeNull();
		});

		it('closes again on a double click', () => {
			render(item('m1', 'hello there'));
			const text = screen.getByText('hello there');
			click(text);
			expect(bar()).toBeInTheDocument();
			// The second press can arrive before the popover listens for outside presses: the click itself closes it.
			fireEvent.click(text, { detail: 2 });
			fireEvent.click(text, { detail: 3 });
			expect(bar()).toBeNull();
		});

		it('does not open on mobile, while selecting, for pending messages or where reactions are off', () => {
			media.mobile = true;
			const first = render(item('m1', 'on a phone'));
			click(screen.getByText('on a phone'));
			first.unmount();
			media.mobile = false;
			render(
				<>
					{item('m2', 'still sending', { msg: { ...msg('still sending'), id: 'm2', pending: 'sending' } as never })}
					{item('m3', 'from afar', { channel: { ...channel, federated_domain: 'talk.example.org' } as never })}
				</>,
			);
			click(screen.getByText('still sending'));
			click(screen.getByText('from afar'));
			expect(bar()).toBeNull();
		});

		it('is open on one message at a time', () => {
			render(<>{item('m1', 'first one')}{item('m2', 'second one')}</>);
			click(screen.getByText('first one'));
			click(screen.getByText('second one'), 70, 80);
			expect(screen.getAllByRole('toolbar')).toHaveLength(1);
			expect(useQuickBarStore.getState().bar?.messageId).toBe('m2');
		});

		it('picks a reaction, marks it, removes it on the next pick and closes each time', () => {
			const { unmount } = render(item('m1', 'hello'));
			click(screen.getByText('hello'));
			fireEvent.click(screen.getAllByRole('button', { name: 'chat.menu.react_with' })[0]);
			expect(wsSetReaction).toHaveBeenLastCalledWith('c1', 'm1', '👍', true);
			expect(bar()).toBeNull();
			unmount();
			render(item('m1', 'hello', { msg: { ...msg('hello'), reactions: [{ emoji: '👍', count: 1, me: true, user_ids: ['me'] }] } }));
			click(screen.getByText('hello'));
			const mine = screen.getAllByRole('button', { name: 'chat.menu.react_with' })[0];
			expect(mine).toHaveAttribute('aria-current', 'true');
			fireEvent.click(mine);
			expect(wsSetReaction).toHaveBeenLastCalledWith('c1', 'm1', '👍', false);
		});

		it('opens the full menu from more', async () => {
			render(item('m1', 'hello'));
			click(screen.getByText('hello'));
			const more = screen.getAllByRole('button', { name: 'chat.menu.more' }).find((b) => bar()!.contains(b))!;
			fireEvent.click(more);
			expect(await screen.findByRole('menu', { name: 'chat.menu.label' })).toBeInTheDocument();
			expect(bar()).toBeNull();
		});

		it('closes on Escape, a press elsewhere, scrolling the feed, right-click and unmounting', async () => {
			const view = render(<div style={{ overflowY: 'auto' }} data-testid="feed">{item('m1', 'hello')}</div>);
			const reopen = async () => {
				click(screen.getByText('hello'));
				expect(bar()).toBeInTheDocument();
				// The popover listens for outside presses from the next task on.
				await new Promise((r) => setTimeout(r, 0));
			};
			await reopen();
			fireEvent.keyDown(document, { key: 'Escape' });
			expect(bar()).toBeNull();
			await reopen();
			fireEvent.pointerDown(document.body, { button: 0 });
			fireEvent.pointerUp(document.body, { button: 0 });
			fireEvent.click(document.body);
			await waitFor(() => expect(bar()).toBeNull());
			await reopen();
			fireEvent.scroll(screen.getByTestId('feed'));
			expect(bar()).toBeNull();
			await reopen();
			fireEvent.contextMenu(document.querySelector('[data-message-row]')!);
			expect(bar()).toBeNull();
			act(() => useQuickBarStore.getState().open({ messageId: 'm1', x: 1, y: 1, row: document.body, feed: null }));
			view.unmount();
			expect(useQuickBarStore.getState().bar).toBeNull();
		});
	});
});

describe('MessageItem with an invite link', () => {
	const link = 'https://cove.example.org/join/abc123';
	const card = () => screen.getByTestId('invite-stub');

	it.each([link, `  ${link}\\ `, `${link}.`, `${link}/,`])('hides a message that is only the link (%j)', (text) => {
		const { container } = renderItem(text);
		expect(card().dataset.code).toBe('abc123');
		expect(card().dataset.underText).toBe('false');
		expect(container.textContent).not.toContain('/join/');
		expect(container.querySelector('a[href]')).toBeNull();
	});

	it.each([`Join us here tonight ${link}`, `${link}\nJoin us here tonight`])('keeps the words and drops the link at either end (%j)', (text) => {
		const { container } = renderItem(text);
		expect(screen.getByText('Join us here tonight')).toBeTruthy();
		expect(card().dataset.underText).toBe('true');
		expect(container.textContent).not.toContain('/join/');
	});

	it('leaves a link in the middle of a sentence', () => {
		const { container } = renderItem(`Use ${link} to get in`);
		expect(container.textContent).toContain(`Use ${link} to get in`);
		expect(card().dataset.underText).toBe('true');
	});

	it('copies the original text from the menu', async () => {
		vi.useRealTimers();
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.assign(navigator, { clipboard: { writeText } });
		renderItem(link);
		fireEvent.contextMenu(card());
		fireEvent.click(await screen.findByText('chat.menu.copy'));
		expect(writeText).toHaveBeenCalledWith(link);
	});
});
