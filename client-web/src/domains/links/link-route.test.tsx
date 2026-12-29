import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ list: vi.fn(), version: vi.fn(), startCall: vi.fn(), toast: vi.fn() }));
vi.mock('@/api/client', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/api/client')>()),
	apiListChannels: api.list,
	apiGetVersion: api.version,
}));
vi.mock('@/ws', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/ws')>()), wsSendReadReceipt: vi.fn() }));
vi.mock('@/hooks/useVoiceChat', () => ({ useVoiceChat: () => ({ startCall: api.startCall }) }));
vi.mock('sonner', async (importOriginal) => ({ ...(await importOriginal<typeof import('sonner')>()), toast: { info: api.toast } }));
vi.mock('@/wailsjs/go/main/App', () => ({ TakeDeepLink: () => Promise.resolve({ other_host: 'other.example' }) }));

import '@/i18n';
import { APIError } from '@/api/client';
import { useReportJump } from '@/domains/reports/store/report-jump.store';
import { useAppStore, useAuthStore, useChannelStore } from '@/store/store';
import { useVoiceStore } from '@/store/voiceStore';
import type { Channel } from '@/types/api';
import CallPrompt from './components/call-prompt';
import LinkRoute from './components/link-route';
import { takeDeepLink } from './desktop';
import { openLinkedChat } from './open';
import { useLinkOverlay } from './overlay';

const me = { id: 'me', username: 'me' };
const group = { id: 'g1', name: 'design-crit', members: ['me', 'u2', 'u3'], member_names: { u2: 'jonas', u3: 'priya' } } as unknown as Channel;
const dm = { id: 'd1', name: '', members: ['me', 'u2'], member_names: { u2: 'sara' } } as unknown as Channel;

beforeEach(() => {
	api.list.mockReset().mockResolvedValue([group]);
	api.version.mockReset().mockResolvedValue({ capabilities: ['webrtc_sfu'] });
	api.startCall.mockReset();
	api.toast.mockReset();
	localStorage.clear();
	sessionStorage.clear();
	useAuthStore.setState({ user: me as never, isAuthLoading: false });
	useChannelStore.setState({ channels: [], activeChannel: null, refreshChannels: vi.fn().mockResolvedValue(undefined) });
	useVoiceStore.setState({ isActive: false, activeChannelId: null, participants: {} });
	useAppStore.setState({ wsState: 'connected' });
	useLinkOverlay.setState({ node: null });
	useReportJump.getState().clear();
});
afterEach(cleanup);

function Where() {
	return <output data-testid="where">{useLocation().pathname}</output>;
}
const visit = (path: string) =>
	render(
		<MemoryRouter initialEntries={[path]}>
			<Routes>
				<Route path="/c/*" element={<LinkRoute />} />
				<Route path="*" element={null} />
			</Routes>
			<Where />
		</MemoryRouter>,
	);
const where = () => screen.getByTestId('where').textContent;

describe('opening /c/...', () => {
	it('takes a signed-in person to the chat and leaves the address at /', async () => {
		visit('/c/g1');
		await waitFor(() => expect(where()).toBe('/'));
		act(() => useChannelStore.setState({ channels: [group] }));
		await waitFor(() => expect(useChannelStore.getState().activeChannel?.id).toBe('g1'));
	});

	it('says the same for a chat that is not there as for one of others', async () => {
		visit('/c/nope');
		expect(await screen.findByText('This chat is not available')).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: 'Open Cove' }));
		expect(where()).toBe('/');
	});

	it('offers to try again when the server cannot be reached', async () => {
		api.list.mockRejectedValueOnce(new Error('network'));
		visit('/c/g1');
		expect(await screen.findByText('Could not load this chat')).toBeInTheDocument();
		expect(screen.queryByText('This chat is not available')).not.toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
		await waitFor(() => expect(where()).toBe('/'));
	});

	it('lets the app page handle a server that wants the account protected first', async () => {
		api.list.mockRejectedValueOnce(new APIError(403, 'protect'));
		visit('/c/g1');
		await waitFor(() => expect(where()).toBe('/'));
	});

	it('sends a signed-out person through the choice and sign-in, keeping the link', async () => {
		useAuthStore.setState({ user: null });
		visit('/c/g1/call');
		fireEvent.click(await screen.findByRole('button', { name: 'Continue in the browser' }));
		await waitFor(() => expect(where()).toBe('/login'));
		expect(sessionStorage.getItem('cove_link')).toBe('/c/g1/call');
		expect(api.list).not.toHaveBeenCalled();
	});

	it('does not ask again after signing in, and forgets the kept link', async () => {
		sessionStorage.setItem('cove_link', '/c/nope');
		useAuthStore.setState({ user: me as never });
		visit('/c/nope');
		expect(await screen.findByText('This chat is not available')).toBeInTheDocument();
		expect(sessionStorage.getItem('cove_link')).toBeNull();
	});

	it('remembers "continue in the browser" when asked to', async () => {
		useAuthStore.setState({ user: null });
		visit('/c/g1');
		fireEvent.click(await screen.findByRole('checkbox', { name: 'Do the same next time' }));
		fireEvent.click(screen.getByRole('button', { name: 'Continue in the browser' }));
		expect(localStorage.getItem('cove_link_choice')).toBe('browser');
	});

	it('shows the ordinary 404 for another address', async () => {
		visit('/c/g1/nothing');
		await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument());
		expect(api.list).not.toHaveBeenCalled();
		expect(where()).toBe('/c/g1/nothing');
	});
});

describe('a message link', () => {
	it('asks the chat to jump, with its own words for a message that is gone', async () => {
		useChannelStore.setState({ channels: [group] });
		await openLinkedChat({ channelId: 'g1', messageId: 'm9', call: false });
		expect(useReportJump.getState().request).toMatchObject({ channelId: 'g1', messageId: 'm9', gone: 'That message is no longer here.' });
		expect(useLinkOverlay.getState().node).toBeNull();
	});
});

describe('a desktop link for another server', () => {
	it('says so, with its host', async () => {
		await takeDeepLink();
		expect(api.toast).toHaveBeenCalledWith(expect.stringContaining('other.example'));
	});
});

const prompt = (channel: Channel) => {
	useChannelStore.setState({ channels: [channel], activeChannel: channel });
	return render(
		<QueryClientProvider client={new QueryClient()}>
			<CallPrompt channelId={channel.id} />
		</QueryClientProvider>,
	);
};

describe('a call link', () => {
	it('asks to start a call and does nothing before the press', async () => {
		prompt(group);
		expect(await screen.findByRole('dialog', { name: /Start a call in .design-crit.\?/ }, { timeout: 3000 })).toBeInTheDocument();
		expect(api.startCall).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole('button', { name: 'Start call' }));
		expect(api.startCall).toHaveBeenCalledWith('g1');
	});

	it('asks to join a running call and shows who is in it', async () => {
		useVoiceStore.setState({ participants: { g1: ['u2', 'u3'] } });
		prompt(group);
		expect(await screen.findByRole('dialog', { name: /Join the call in/ }, { timeout: 3000 })).toBeInTheDocument();
		expect(screen.getByText(/jonas.*and.*priya.*are in the call/)).toBeInTheDocument();
		expect(api.startCall).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole('button', { name: 'Join call' }));
		expect(api.startCall).toHaveBeenCalledWith('g1');
	});

	it('names the person in a direct chat and closes on Escape without joining', async () => {
		prompt(dm);
		const dialog = await screen.findByRole('dialog', { name: /Start a call with .sara.\?/ }, { timeout: 3000 });
		fireEvent.keyDown(dialog, { key: 'Escape' });
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(api.startCall).not.toHaveBeenCalled();
	});

	it.each([
		['the person is in that call already', () => useVoiceStore.setState({ isActive: true, activeChannelId: 'g1' })],
		['the server has calls only in native clients', () => api.version.mockResolvedValue({ capabilities: ['raw_udp_media'] })],
	])('asks nothing when %s', async (_name, arrange) => {
		arrange();
		prompt(group);
		await act(() => new Promise((r) => setTimeout(r, 900)));
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(api.startCall).not.toHaveBeenCalled();
	});
});
