import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({ preview: vi.fn(), join: vi.fn() }));
vi.mock('react-i18next', async (importOriginal) => ({
	...(await importOriginal<typeof import('react-i18next')>()),
	useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock('@/api/client', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/api/client')>()),
	apiPreviewInvite: api.preview,
	apiJoinChannel: api.join,
}));
vi.mock('@/components/Avatar', () => ({ ChannelAvatar: () => <span data-testid="avatar" /> }));
const store = vi.hoisted(() => ({ refreshChannels: vi.fn(), setActiveChannel: vi.fn(), channels: [{ id: 'g1' }] }));
vi.mock('@/store/store', () => ({
	useChannelStore: Object.assign((sel: (s: unknown) => unknown) => sel(store), { getState: () => store }),
}));

import { APIError, NetworkError } from '@/api/client';
import { BubbleContext } from '@/domains/messages/components/bubble-context';
import { JoinPreview } from './JoinPreview';

const data = { id: 'g1', name: 'Tide Watchers', description: 'Weekly meetup', is_private: false, member_count: 3, already_member: false };
const claim = vi.fn();

const show = (props: { underText?: boolean; onDone?: () => void; onDead?: () => void } = {}) =>
	render(
		<QueryClientProvider client={new QueryClient()}>
			<BubbleContext.Provider value={{ time: <span>11:48</span>, claim, hasHeader: false, own: false }}>
				<JoinPreview inviteCode="abc" {...props} />
			</BubbleContext.Provider>
		</QueryClientProvider>,
	);

afterEach(() => vi.clearAllMocks());

describe('JoinPreview', () => {
	it('carries the time itself, and leaves it to the text when there is one', async () => {
		api.preview.mockResolvedValue(data);
		const alone = show();
		await screen.findByText('Tide Watchers');
		expect(screen.getByText('11:48')).toBeTruthy();
		expect(claim).toHaveBeenCalledWith('inline');
		alone.unmount();
		claim.mockClear();
		show({ underText: true });
		await screen.findByText('Tide Watchers');
		expect(screen.queryByText('11:48')).toBeNull();
		expect(claim).not.toHaveBeenCalled();
	});

	it('joins, showing progress, then opens the group', async () => {
		api.preview.mockResolvedValue(data);
		let finish: (v: unknown) => void = () => {};
		api.join.mockReturnValue(new Promise((r) => (finish = r)));
		const onDone = vi.fn();
		show({ onDone });
		fireEvent.click(await screen.findByRole('button', { name: 'channel.invite.preview.join' }));
		const busy = await screen.findByRole('button', { name: 'channel.invite.preview.joining' });
		expect(busy).toBeDisabled();
		finish({ id: 'g1' });
		await waitFor(() => expect(onDone).toHaveBeenCalledWith({ id: 'g1' }));
		expect(store.setActiveChannel).toHaveBeenCalled();
	});

	it('says why joining failed and lets the user try again', async () => {
		api.preview.mockResolvedValue(data);
		api.join.mockRejectedValue(new APIError(403, 'You were removed'));
		show();
		fireEvent.click(await screen.findByRole('button', { name: 'channel.invite.preview.join' }));
		expect(await screen.findByRole('alert')).toHaveTextContent('You were removed');
		expect(screen.getByRole('button', { name: 'channel.invite.preview.join' })).toBeEnabled();
	});

	it('offers to open a group the user is already in', async () => {
		api.preview.mockResolvedValue({ ...data, already_member: true });
		show();
		fireEvent.click(await screen.findByRole('button', { name: 'channel.invite.preview.open' }));
		await waitFor(() => expect(store.setActiveChannel).toHaveBeenCalled());
		expect(api.join).not.toHaveBeenCalled();
	});

	it('says an unknown code expired, with no action', async () => {
		api.preview.mockRejectedValue(new APIError(404, 'channel not found'));
		show();
		expect(await screen.findByText('channel.invite.preview.expired')).toBeTruthy();
		expect(screen.queryByRole('button')).toBeNull();
		expect(screen.getByText('11:48')).toBeTruthy();
	});

	it('tells the message when the code is unknown, so a link to another server stays readable', async () => {
		api.preview.mockRejectedValue(new APIError(404, 'channel not found'));
		const onDead = vi.fn();
		show({ onDead });
		await waitFor(() => expect(onDead).toHaveBeenCalledTimes(1));
	});

	it('does not call a network failure expired, and retries', async () => {
		api.preview.mockRejectedValueOnce(new NetworkError()).mockResolvedValue(data);
		show();
		expect(await screen.findByText('channel.invite.preview.offline')).toBeTruthy();
		expect(screen.queryByText('channel.invite.preview.expired')).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'channel.invite.preview.retry' }));
		expect(await screen.findByText('Tide Watchers')).toBeTruthy();
	});

	it('keeps the server message for other failures', async () => {
		api.preview.mockRejectedValue(new APIError(429, 'Slow down'));
		show();
		expect(await screen.findByText('Slow down')).toBeTruthy();
		expect(screen.getByText('channel.invite.preview.unavailable')).toBeTruthy();
	});
});
