import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import '@/i18n';
import '../strings/register';

const h = vi.hoisted(() => ({ check: vi.fn(), approve: vi.fn(), supports: true }));
vi.mock('../api/app-connect.api', () => ({ apiCheckAppConnect: h.check, apiApproveAppConnect: h.approve }));
vi.mock('@/domains/system/api/use-server-capabilities', () => ({ useServerCapabilities: () => ({ isLoaded: true, supports: () => h.supports }) }));
vi.mock('@/domains/sign-in/components/protection-gate', () => ({ ProtectionGate: ({ children }: { children: React.ReactNode }) => children }));

import { APIError } from '@/api/client';
import { pendingLink } from '@/lib/link-path';
import { useAuthStore } from '@/store/store';
import type { AuthUser } from '@/types/api';
import ConnectAppPage from './connect-app-page';

const params = {
	name: 'Boards',
	username: 'boards',
	redirect_uri: 'https://boards.example.com/cove/callback',
	scopes: 'messages.send messages.read',
	state: 'state-0123456789abcdef',
	code_challenge: 'c'.repeat(43),
	code_challenge_method: 'S256',
};
const search = `?${new URLSearchParams(params)}`;
const back = 'https://boards.example.com/cove/callback?code=abc&state=state-0123456789abcdef';
const checked = { name: 'Boards', username: 'boards', username_taken: false, host: 'boards.example.com', scopes: ['messages.read', 'messages.send'], reconnect: false };

const go = vi.fn();
function Login() {
	const from = (useLocation().state as { from: { pathname: string; search: string } }).from;
	return <p>login for {from.pathname + from.search}</p>;
}
const open = (query = search) =>
	render(
		<MemoryRouter initialEntries={[`/connect/app${query}`]}>
			<Routes>
				<Route path="/connect/app" element={<ConnectAppPage go={go} />} />
				<Route path="/login" element={<Login />} />
			</Routes>
		</MemoryRouter>,
	);
const as = (server_role: string | null) =>
	useAuthStore.setState({ isAuthLoading: false, user: server_role === null ? null : ({ id: 'u1', username: 'maya', server_role } as AuthUser) });
const refused = (status: number, body: { error: string; code?: string }) => new APIError(status, body.error, body);
const button = (name: string) => screen.getByRole('button', { name });
const nameField = () => screen.getByLabelText('Its name in Cove');

describe('ConnectAppPage', () => {
	beforeEach(() => {
		sessionStorage.clear();
		h.supports = true;
		h.check.mockReset().mockResolvedValue(checked);
		h.approve.mockReset().mockResolvedValue({ redirect_to: back });
		go.mockReset();
		as('admin');
	});

	it('shows who asks, from where and for what, then connects once', async () => {
		open();
		expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Connect Boards to this server?');
		expect(screen.getByText('boards.example.com')).toHaveAttribute('dir', 'ltr');
		expect(screen.getByText('Send messages')).toBeInTheDocument();
		expect(screen.getByText('Read every message')).toBeInTheDocument();
		expect(screen.queryByText('See who is in the chat')).toBeNull();
		expect(screen.getByText(/server admin/)).toHaveTextContent('Signed in as maya, server admin');
		expect(document.querySelector('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
		expect(h.check).toHaveBeenCalledWith(params);
		fireEvent.click(button('Connect'));
		fireEvent.click(button('Connect'));
		await waitFor(() => expect(go).toHaveBeenCalledWith(back));
		expect(h.approve).toHaveBeenCalledTimes(1);
		expect(button('Connect')).toBeDisabled();
	});

	it('sends a signed-out person to sign in, remembering the whole address', () => {
		as(null);
		open();
		expect(screen.getByText(`login for /connect/app${search}`)).toBeInTheDocument();
		expect(pendingLink()).toBe(`/connect/app${search}`);
		expect(h.check).not.toHaveBeenCalled();
	});

	it('shows a broken request without asking the server or signing in', () => {
		as(null);
		open(`${search}&extra=1`);
		expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('This request is not valid');
		expect(button('Open Cove')).toBeInTheDocument();
		expect(h.check).not.toHaveBeenCalled();
		expect(go).not.toHaveBeenCalled();
	});

	it.each(['moderator', ''])('asks an admin when the role is "%s", and copies the address', async (role) => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
		as(role);
		open();
		expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Ask an admin to connect Boards');
		fireEvent.click(button('Copy address'));
		expect(await screen.findByText('Address copied')).toBeInTheDocument();
		expect(writeText).toHaveBeenCalledWith(window.location.href);
		expect(h.check).not.toHaveBeenCalled();
	});

	it.each([
		[refused(403, { error: 'x', code: 'bots_disabled' }), 'Bots are switched off on this server'],
		[refused(403, { error: 'apiErrors.connect_bot_disabled', code: 'forbidden' }), 'Boards is switched off here'],
		[refused(403, { error: 'forbidden', code: 'forbidden' }), 'Ask an admin to connect Boards'],
		[refused(404, { error: 'nope' }), 'This server cannot connect apps yet'],
		[refused(400, { error: 'apiErrors.connect_request_invalid', code: 'validation_failed' }), 'This request is not valid'],
	])('turns a refusal into its page (%#)', async (error, title) => {
		h.check.mockRejectedValue(error);
		open();
		await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title));
		expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
	});

	it('says so on a server without the capability', () => {
		h.supports = false;
		open();
		expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('This server cannot connect apps yet');
		expect(h.check).not.toHaveBeenCalled();
	});

	it('offers to try again when the server cannot be reached', async () => {
		h.check.mockRejectedValueOnce(new Error('offline'));
		open();
		fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
		expect(await screen.findByRole('heading', { name: 'Connect Boards to this server?' })).toBeInTheDocument();
	});

	it('checks the name while it is typed', async () => {
		h.check.mockResolvedValue({ ...checked, username_taken: true });
		open();
		expect(await screen.findByText('Someone already uses this name. Pick another.')).toBeInTheDocument();
		expect(button('Connect')).toBeDisabled();
		fireEvent.change(nameField(), { target: { value: 'No Good' } });
		expect(screen.getByRole('alert')).toHaveTextContent('Use 2 to 32');
		expect(nameField()).toHaveAttribute('aria-invalid', 'true');
		fireEvent.change(nameField(), { target: { value: 'boards2' } });
		expect(screen.queryByRole('alert')).toBeNull();
		fireEvent.click(button('Connect'));
		await waitFor(() => expect(h.approve).toHaveBeenCalledWith({ ...params, username: 'boards2' }));
	});

	it('shows a name taken meanwhile and stays', async () => {
		h.approve.mockRejectedValue(refused(409, { error: 'apiErrors.username_taken', code: 'conflict' }));
		open();
		fireEvent.click(await screen.findByRole('button', { name: 'Connect' }));
		expect(await screen.findByText('Someone already uses this name. Pick another.')).toBeInTheDocument();
		expect(go).not.toHaveBeenCalled();
		expect(button('Cancel')).toBeEnabled();
	});

	it('cancels back to the app, once', async () => {
		open();
		fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
		fireEvent.click(button('Cancel'));
		expect(go).toHaveBeenCalledTimes(1);
		expect(go).toHaveBeenCalledWith('https://boards.example.com/cove/callback?error=access_denied&state=state-0123456789abcdef');
		expect(h.approve).not.toHaveBeenCalled();
	});

	it('never follows an answer that leads somewhere else', async () => {
		h.approve.mockResolvedValue({ redirect_to: 'https://evil.example/cove/callback?code=abc&state=state-0123456789abcdef' });
		open();
		fireEvent.click(await screen.findByRole('button', { name: 'Connect' }));
		await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('This request is not valid'));
		expect(go).not.toHaveBeenCalled();
	});

	it('asks to connect again, with the name fixed', async () => {
		h.check.mockResolvedValue({ ...checked, username: 'other', reconnect: true, bot: { id: 'b', username: 'boards' }, previous_scopes: ['messages.send'] });
		open();
		expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Connect Boards again?');
		expect(screen.getByText('@boards')).toBeInTheDocument();
		expect(screen.getByText('boards.example.com')).toHaveAttribute('dir', 'ltr');
		expect(screen.getByText('Send messages').parentElement).not.toHaveTextContent('New');
		expect(screen.getByText('Read every message').parentElement).toHaveTextContent('New');
		expect(screen.queryByRole('textbox')).toBeNull();
		fireEvent.click(button('Connect again'));
		await waitFor(() => expect(go).toHaveBeenCalledWith(back));
		expect(h.approve).toHaveBeenCalledWith(params);
	});
});
