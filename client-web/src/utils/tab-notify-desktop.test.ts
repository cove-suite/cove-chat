// tab-notify-desktop.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initTabNotifications } from '@/utils/tab-notify';
import { useAuthStore, useChannelStore } from '@/store/store';
import { useWhisperStore } from '@/store/whisperStore';
import { MUTE_FOREVER } from '@/domains/channels/utils/chat-prefs';
import type { Channel } from '@/types/api';

const chat = (over: Partial<Channel>) => ({ id: over.id ?? 'c', members: [], ...over }) as Channel;
const invite = { sessionId: 's', initiatorId: 'p', initiatorUsername: 'p' };

describe('desktop app badge', () => {
	const setUnread = vi.fn(() => Promise.resolve());
	let stop = () => {};

	beforeEach(() => {
		setUnread.mockClear();
		document.documentElement.lang = 'en';
		(window as any).go = { main: { App: { SetUnread: setUnread } } };
		useAuthStore.setState({ user: { id: 'me' } as never });
		useChannelStore.setState({ channels: [] });
		useWhisperStore.setState({ incomingInvite: null, unreadCount: 0, activeSession: null });
	});
	afterEach(() => {
		stop();
		delete (window as any).go;
	});

	it('sends the count of chats that may notify, only when it changes', () => {
		stop = initTabNotifications();
		expect(setUnread.mock.calls).toEqual([[0, false, '']]);
		const channels = [
			chat({ id: 'a', unread_count: 2 }),
			chat({ id: 'b', unread_count: 5, archived: true }),
			chat({ id: 'c', unread_count: 7, muted_until: MUTE_FOREVER }),
		];
		useChannelStore.setState({ channels });
		useChannelStore.setState({ channels: [...channels] });
		expect(setUnread.mock.calls).toEqual([[0, false, ''], [2, false, 'Unread messages: 2']]);
	});

	it('shows a dot only when nothing has a number', () => {
		stop = initTabNotifications();
		useWhisperStore.setState({ incomingInvite: invite as never });
		expect(setUnread).toHaveBeenLastCalledWith(0, true, 'New activity');
		useChannelStore.setState({ channels: [chat({ unread_count: 1 })] });
		expect(setUnread).toHaveBeenLastCalledWith(1, false, 'Unread messages: 1');
	});

	it('clears on sign-out', () => {
		useChannelStore.setState({ channels: [chat({ unread_count: 3 })] });
		stop = initTabNotifications();
		expect(setUnread).toHaveBeenLastCalledWith(3, false, 'Unread messages: 3');
		useAuthStore.setState({ user: null });
		expect(setUnread).toHaveBeenLastCalledWith(0, false, '');
	});

	it('does nothing in an older desktop build', () => {
		(window as any).go = { main: { App: {} } };
		expect(() => (stop = initTabNotifications())).not.toThrow();
		expect(setUnread).not.toHaveBeenCalled();
	});
});
