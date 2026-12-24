import { expect, it, vi } from 'vitest';

const handlers = vi.hoisted(() => new Map<string, ((payload: unknown) => unknown)[]>());
const show = vi.hoisted(() => vi.fn());

vi.mock('@/ws', async (original) => ({
	...(await original<typeof import('@/ws')>()),
	onWS: (type: string, fn: (payload: unknown) => unknown) => {
		handlers.set(type, [...(handlers.get(type) ?? []), fn]);
		return () => {};
	},
	decryptText: vi.fn(async () => 'Yes! ||the gardener||'),
	decryptMessage: vi.fn(async () => 'Yes! ||the gardener||'),
}));
vi.mock('@/utils/notifications', async (original) => ({
	...(await original<typeof import('@/utils/notifications')>()),
	showBrowserNotification: show,
	playNotificationSound: vi.fn(),
}));
vi.mock('@/domains/desktop/utils/notify-decision', () => ({ planMessageNotification: () => ({ viewing: false, showPopup: true }) }));

import { useAuthStore, useChannelStore } from './store';
import { initWebSocket } from './ws.manager';

it('a notification never quotes hidden text', async () => {
	useAuthStore.setState({ user: { id: 'me', username: 'me' } } as never);
	useChannelStore.setState({ channels: [{ id: 'c1', name: 'g', members: ['me', 'u1'], member_names: { u1: 'Sara' } }] } as never);
	initWebSocket();

	for (const fn of handlers.get('message') ?? []) await fn({ id: 'm1', channel_id: 'c1', sender_id: 'u1', type: 'text', sent_at: '2026-01-01T10:00:00Z' });

	await vi.waitFor(() => expect(show).toHaveBeenCalled());
	expect(show.mock.calls[0][1]).toBe('Yes! Hidden text');
});
