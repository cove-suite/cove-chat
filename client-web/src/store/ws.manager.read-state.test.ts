import { expect, it, vi } from 'vitest';

const handlers = vi.hoisted(() => new Map<string, ((payload: unknown) => unknown)[]>());

vi.mock('@/ws', async (original) => ({
	...(await original<typeof import('@/ws')>()),
	onWS: (type: string, fn: (payload: unknown) => unknown) => {
		handlers.set(type, [...(handlers.get(type) ?? []), fn]);
		return () => {};
	},
}));

import { useChannelStore } from './store';
import { initWebSocket } from './ws.manager';

it('a chat read on another device takes the server counts', () => {
	useChannelStore.setState({ channels: [{ id: 'c1', unread_count: 4, unread_mentions: 1 }, { id: 'c2', unread_count: 2 }] } as never);
	initWebSocket();

	for (const fn of handlers.get('read_state') ?? []) fn({ channel_id: 'c1', unread_count: 0, unread_mentions: 0 });

	expect(useChannelStore.getState().channels.map((c) => [c.unread_count, c.unread_mentions])).toEqual([[0, 0], [2, undefined]]);
});
