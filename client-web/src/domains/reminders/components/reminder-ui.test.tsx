import { act, fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@cove-suite/ui';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
	listeners: new Map<string, Set<(payload: unknown) => void>>(),
	list: vi.fn(),
	get: vi.fn(),
	set: vi.fn(),
	remove: vi.fn(),
	notify: vi.fn(),
	error: vi.fn(),
	success: vi.fn(),
	capabilities: ['reminders'] as string[],
	body: '',
}));
vi.mock('@/ws', () => ({
	onWS: (type: string, cb: (payload: unknown) => void) => {
		if (!h.listeners.has(type)) h.listeners.set(type, new Set());
		h.listeners.get(type)!.add(cb);
		return () => h.listeners.get(type)!.delete(cb);
	},
	decryptText: vi.fn(async (_c: string, ciphertext: string) => ciphertext),
	decryptMessage: vi.fn(async () => h.body),
	wsSendReadReceipt: vi.fn(),
}));
vi.mock('../api/reminders', () => ({
	apiListReminders: h.list,
	apiSetReminder: h.set,
	apiMoveReminder: vi.fn(),
	apiDeleteReminder: h.remove,
	apiGetMessage: h.get,
}));
vi.mock('@/domains/system/api/use-server-capabilities', () => ({
	useServerCapabilities: () => ({ isLoaded: true, supports: (name: string) => h.capabilities.includes(name) }),
}));
vi.mock('@/components/Avatar', () => ({ Avatar: () => null }));
vi.mock('@/domains/emoji/components/emoji', () => ({ EmojiText: ({ text }: { text: string }) => <>{text}</> }));
vi.mock('@/utils/notifications', () => ({ playNotificationSound: vi.fn(), showBrowserNotification: h.notify }));
vi.mock('sonner', () => ({ toast: { error: h.error, success: h.success } }));

import { APIError } from '@/api/client';
import { useReportJump } from '@/domains/reports/store/report-jump.store';
import { useAuthStore, useChannelStore, useCryptoStore } from '@/store/store';
import type { Channel, Message } from '@/types/api';
import { saveReminder } from '../hooks/use-reminder-actions';
import { useRemindersStore } from '../store/reminders.store';
import { reminderStringsReady } from '../strings/register';
import { onReminderDue, reminderPreview } from '../ws-handlers';
import { RemindMenu } from './remind-menu';
import { ReminderCard } from './reminder-card';
import { ReminderHost } from './reminder-host';

const chat = { id: 'c1', name: 'Trip', kind: 'group', members: [], member_names: { u2: 'Sara' } } as unknown as Channel;
const saved = { id: 's1', name: '', kind: 'saved', members: ['me'] } as unknown as Channel;
const quoted = { id: 'm1', channel_id: 'c1', sender_id: 'u2', type: 'text', sent_at: '2030-01-01T00:00:00Z', ciphertext: 'Bring the tickets', nonce: 'n' };
const due = {
	id: 'r-msg',
	channel_id: 's1',
	sender_id: 'me',
	type: 'reminder',
	sent_at: new Date().toISOString(),
	text: '{"channel_id":"c1","message_id":"m1"}',
} as Message & { text: string };
const waiting = { id: 'r1', channel_id: 'c1', message_id: 'm1', remind_at: new Date(Date.now() + 3 * 3600_000).toISOString() };

const render = (ui: ReactElement) =>
	rtlRender(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const emit = (type: string, payload: unknown) => act(async () => h.listeners.get(type)?.forEach((cb) => cb(payload)));

beforeAll(() => reminderStringsReady());
beforeEach(() => {
	vi.clearAllMocks();
	h.listeners.clear();
	h.capabilities = ['reminders'];
	h.body = due.text;
	h.get.mockReset().mockResolvedValue(quoted);
	h.list.mockReset().mockResolvedValue([]);
	useAuthStore.setState({ user: { id: 'me', username: 'me' } as never });
	useChannelStore.setState({ channels: [chat, saved], activeChannel: saved });
	useCryptoStore.setState({ channelKeys: new Map([['c1', new Uint8Array(32)]]) });
	useRemindersStore.setState({ owner: '', items: [], picker: null });
});

describe('reminder card', () => {
	const card = () => render(<ReminderCard msg={due} channel={saved} />);

	it('shows the quoted message, read with one request, and goes to it', async () => {
		card();
		expect(await screen.findByText('Bring the tickets')).toBeInTheDocument();
		expect(screen.getByText('Sara')).toBeInTheDocument();
		expect(h.get).toHaveBeenCalledTimes(1);
		expect(h.get).toHaveBeenCalledWith('c1', 'm1');
		fireEvent.click(screen.getByRole('button', { name: 'Go to message' }));
		expect(useChannelStore.getState().activeChannel?.id).toBe('c1');
		expect(useReportJump.getState().request).toMatchObject({ channelId: 'c1', messageId: 'm1' });
	});

	it('says so when the server no longer shows the message', async () => {
		for (const status of [404, 403]) {
			h.get.mockRejectedValue(new APIError(status, 'no'));
			const view = card();
			expect(await screen.findByText('This message is no longer available')).toBeInTheDocument();
			expect(screen.queryByRole('button', { name: 'Go to message' })).not.toBeInTheDocument();
			view.unmount();
		}
	});

	it('shows the copy the app already has, then takes the server answer', async () => {
		let refuse: (err: unknown) => void = () => {};
		h.get.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
		const client = new QueryClient();
		client.setQueryData(['messages', 'c1'], { pages: [[{ ...quoted, text: 'Bring the tickets' }]], pageParams: [] });
		rtlRender(
			<QueryClientProvider client={client}>
				<ReminderCard msg={due} channel={saved} />
			</QueryClientProvider>,
		);
		expect(screen.getByText('Bring the tickets')).toBeInTheDocument();
		await act(async () => refuse(new APIError(404, 'no')));
		expect(await screen.findByText('This message is no longer available')).toBeInTheDocument();
	});

	it('follows a delete that happens while it is shown', async () => {
		card();
		await screen.findByText('Bring the tickets');
		await emit('message_delete', { channel_id: 'c1', message_id: 'm1' });
		expect(await screen.findByText('This message is no longer available')).toBeInTheDocument();
	});

	it('says so when the chat was left, without reading anything', async () => {
		useChannelStore.setState({ channels: [saved] });
		card();
		expect(await screen.findByText('This message is no longer available')).toBeInTheDocument();
		expect(h.get).not.toHaveBeenCalled();
	});

	it('goes without the quote when offline and tries again on reconnect', async () => {
		h.get.mockRejectedValueOnce(new Error('offline'));
		card();
		expect(await screen.findByRole('button', { name: 'Snooze' })).toBeInTheDocument();
		expect(screen.queryByText('Bring the tickets')).not.toBeInTheDocument();
		expect(screen.queryByText('This message is no longer available')).not.toBeInTheDocument();
		await emit('open', null);
		expect(await screen.findByText('Bring the tickets')).toBeInTheDocument();
	});

	it('is a plain unknown message on a server without reminders', () => {
		h.capabilities = [];
		card();
		expect(screen.queryByTestId('reminder-card')).not.toBeInTheDocument();
		expect(h.get).not.toHaveBeenCalled();
	});
});

describe('message menu', () => {
	const open = () => {
		render(
			<ContextMenu>
				<ContextMenuTrigger>row</ContextMenuTrigger>
				<ContextMenuContent>
					<RemindMenu channelId="c1" messageId="m1" />
				</ContextMenuContent>
			</ContextMenu>,
		);
		fireEvent.contextMenu(screen.getByText('row'));
	};

	it('sets a reminder from the keyboard', async () => {
		h.set.mockResolvedValue(waiting);
		open();
		fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Remind me' }), { key: 'ArrowRight' });
		fireEvent.click(screen.getByTestId('remind-tomorrow'));
		await waitFor(() => expect(useRemindersStore.getState().items).toHaveLength(1));
		expect(h.set.mock.lastCall![0]).toEqual({ channel_id: 'c1', message_id: 'm1' });
		expect(h.set.mock.lastCall![1].getHours()).toBe(9);
	});

	it('is absent without the capability', () => {
		h.capabilities = [];
		open();
		expect(screen.queryByRole('menuitem', { name: 'Remind me' })).not.toBeInTheDocument();
	});

	it('refuses a past or too distant time before sending', async () => {
		expect(await saveReminder({ channel_id: 'c1', message_id: 'm1' }, new Date(Date.now() - 1000))).toBe(false);
		expect(await saveReminder({ channel_id: 'c1', message_id: 'm1' }, new Date(Date.now() + 400 * 86_400_000))).toBe(false);
		expect(h.set).not.toHaveBeenCalled();
		expect(h.error).toHaveBeenCalledTimes(2);
	});
});

describe('list in Saved Messages', () => {
	it('is read only in Saved Messages', () => {
		render(<ReminderHost channel={chat} />);
		expect(h.list).not.toHaveBeenCalled();
	});

	it('shows only when there are reminders, follows reminder_update and removes one', async () => {
		render(<ReminderHost channel={saved} />);
		await waitFor(() => expect(h.list).toHaveBeenCalled());
		expect(screen.queryByTestId('reminders-bar')).not.toBeInTheDocument();

		h.list.mockResolvedValue([waiting]);
		await emit('reminder_update', {});
		fireEvent.click(await screen.findByTestId('reminders-bar'));
		expect(await screen.findByText('Bring the tickets')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Change time' })).toBeInTheDocument();

		h.remove.mockResolvedValue({});
		fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
		await waitFor(() => expect(screen.queryByTestId('reminders-bar')).not.toBeInTheDocument());
		expect(h.remove).toHaveBeenCalledWith('r1');
	});

	it("never shows another account's list", () => {
		useRemindersStore.setState({ owner: 'someone', items: [waiting] });
		h.list.mockReturnValue(new Promise(() => {}));
		render(<ReminderHost channel={saved} />);
		expect(screen.queryByTestId('reminders-bar')).not.toBeInTheDocument();
	});
});

describe('notification and preview', () => {
	it('previews as a short word, not the body', async () => {
		expect(await reminderPreview()).toBe('Reminder');
	});

	it('names the chat and never quotes the message', async () => {
		useChannelStore.setState({ activeChannel: chat });
		vi.spyOn(document, 'hasFocus').mockReturnValue(false);
		await onReminderDue(due);
		expect(h.notify).toHaveBeenCalledWith('Reminder', 'A message in Trip', expect.objectContaining({ channelId: 's1' }));
		expect(h.get).not.toHaveBeenCalled();
	});

	it('stays quiet while Saved Messages is being looked at', async () => {
		vi.spyOn(document, 'hasFocus').mockReturnValue(true);
		await onReminderDue(due);
		expect(h.notify).not.toHaveBeenCalled();
	});
});
