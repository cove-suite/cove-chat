import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import '@/i18n';
import '../strings/register';

const h = vi.hoisted(() => ({
	get: vi.fn(),
	logout: vi.fn(),
	connect: vi.fn(),
	disconnect: vi.fn(),
	capabilities: ['two_factor', 'passkeys'],
	auth: { user: { token: 't' }, fetchRelationships: vi.fn(), fetchIncomingRequests: vi.fn() } as Record<string, unknown>,
}));
vi.mock('../api/sign-in.api', () => ({ apiGetSecurity: h.get, apiTwoFactorSetup: vi.fn(), securityKey: ['security'] }));
vi.mock('@/domains/system/api/use-server-capabilities', () => ({
	useServerCapabilities: () => ({ supports: (name: string) => h.capabilities.includes(name) }),
}));
vi.mock('@/store/store', () => ({
	useAuthStore: Object.assign((select: (s: unknown) => unknown) => select({ ...h.auth, logout: h.logout }), { getState: () => h.auth }),
}));
vi.mock('@/store/channels.slice', () => ({ useChannelStore: { getState: () => ({ refreshChannels: vi.fn() }) } }));
vi.mock('@/store/ws.manager', () => ({ connectWS: h.connect, disconnectWS: h.disconnect }));

import { protectionRefused, resetProtectionState } from '../store/protection.store';
import { ProtectionGate } from './protection-gate';

const info = (required: boolean, dueIn?: number) => ({
	two_factor: { enabled: !required, recovery_left: 0 },
	passkeys: [],
	protection: { required, due_at: dueIn === undefined ? undefined : new Date(Date.now() + dueIn).toISOString() },
});
const DAY = 86_400_000;
const show = () => {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(
		<QueryClientProvider client={client}>
			<ProtectionGate>
				<p>the app</p>
			</ProtectionGate>
		</QueryClientProvider>,
	);
	return client;
};
const button = (name: string) => screen.queryByRole('button', { name });

describe('Protect your account', () => {
	// The prompt loads lazily; transform it once so the first test does not wait on that.
	beforeAll(() => import('./protect-prompt'), 30_000);
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubGlobal('PublicKeyCredential', class {});
		resetProtectionState();
		h.capabilities = ['two_factor', 'passkeys'];
	});

	it('can be put off while there is more than a day left', async () => {
		h.get.mockResolvedValue(info(true, 5 * DAY));
		show();
		expect(await screen.findByRole('dialog')).toHaveTextContent('Protect your account');
		expect(button('Add a passkey')).toBeInTheDocument();
		expect(button('Sign out')).not.toBeInTheDocument();
		fireEvent.click(button('Later')!);
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(screen.getByText('the app')).toBeInTheDocument();
	});

	it('has no Later on the last day and stays open on Escape', async () => {
		h.get.mockResolvedValue(info(true, DAY / 2));
		show();
		const dialog = await screen.findByRole('dialog');
		expect(button('Later')).not.toBeInTheDocument();
		fireEvent.keyDown(dialog, { key: 'Escape' });
		expect(screen.getByRole('dialog')).toBeInTheDocument();
		expect(screen.getByText('the app')).toBeInTheDocument();
	});

	it('does not load the app past the due date, and offers Sign out', async () => {
		h.get.mockResolvedValue(info(true, -1000));
		show();
		await waitFor(() => expect(screen.queryByText('the app')).not.toBeInTheDocument());
		expect(button('Later')).not.toBeInTheDocument();
		expect(h.disconnect).toHaveBeenCalled();
		fireEvent.click(button('Sign out')!);
		expect(h.logout).toHaveBeenCalled();
	});

	it('closes by itself once protected after a refusal, and reconnects', async () => {
		h.get.mockResolvedValue(info(true));
		protectionRefused();
		const client = show();
		expect(await screen.findByRole('dialog')).toBeInTheDocument();
		expect(screen.queryByText('the app')).not.toBeInTheDocument();
		h.get.mockResolvedValue(info(false));
		await client.invalidateQueries({ queryKey: ['security'] });
		expect(await screen.findByText('the app')).toBeInTheDocument();
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(h.connect).toHaveBeenCalledWith('t');
	});

	it('asks nothing of a server without two-step sign-in', async () => {
		h.capabilities = [];
		show();
		await new Promise((r) => setTimeout(r, 30));
		expect(h.get).not.toHaveBeenCalled();
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});
});
