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

it('a deleted account drops the cached profile and refetches the chat list', async () => {
	vi.useFakeTimers();
	const invalidateQueries = vi.fn();
	(window as never as { queryClient: unknown }).queryClient = { invalidateQueries };
	const refreshChannels = vi.fn().mockResolvedValue(undefined);
	useChannelStore.setState({ refreshChannels } as never);
	initWebSocket();

	for (const fn of handlers.get('channel_update') ?? []) fn({ type: 'account_deleted', channel_id: 'c1', user_id: 'b1' });
	await vi.advanceTimersByTimeAsync(200);

	const keys = invalidateQueries.mock.calls.map((c) => c[0].queryKey);
	expect(keys).toContainEqual(['users']);
	expect(keys).toContainEqual(['channels', 'c1', 'members']);
	expect(refreshChannels).toHaveBeenCalled();
	vi.useRealTimers();
});
