import { afterEach, expect, it, vi } from 'vitest';

const handlers = vi.hoisted(() => new Map<string, ((payload: unknown) => void)[]>());

vi.mock('@/ws', async (original) => ({
	...(await original<typeof import('@/ws')>()),
	onWS: (type: string, fn: (payload: unknown) => void) => {
		handlers.set(type, [...(handlers.get(type) ?? []), fn]);
		return () => {};
	},
}));

import { pinsKey } from '@/domains/pins/hooks/use-pins';
import { useChannelStore } from './store';
import { initWebSocket } from './ws.manager';

afterEach(() => {
	delete (window as unknown as { queryClient?: unknown }).queryClient;
});

it('reads the pins again when the chat key arrives after them', () => {
	const invalidateQueries = vi.fn(() => Promise.resolve());
	(window as unknown as { queryClient?: unknown }).queryClient = { invalidateQueries };
	useChannelStore.setState({ refreshChannels: vi.fn(() => Promise.resolve()) } as never);
	initWebSocket();

	for (const fn of handlers.get('channel_key') ?? []) fn({ channel_id: 'c1' });

	expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: pinsKey('c1') });
});
