import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import '@/i18n';
import '../strings/register';

const api = vi.hoisted(() => ({
	apiGetSecurity: vi.fn(),
	apiSsoLink: vi.fn(),
	apiSsoUnlink: vi.fn(),
	apiSetPassword: vi.fn(),
	apiConfirmStart: vi.fn(),
	apiConfirmFinish: vi.fn(),
	apiNewRecoveryCodes: vi.fn(),
}));
const admin = vi.hoisted(() => ({ apiAdminSso: vi.fn(), apiAddProvider: vi.fn(), apiEditProvider: vi.fn(), apiRemoveProvider: vi.fn(), apiTestProvider: vi.fn() }));
const sso = vi.hoisted(() => ({ goTo: vi.fn(), signIn: vi.fn(), passkey: vi.fn() }));
vi.mock('../api/sign-in.api', () => ({ ...api, securityKey: ['security'] }));
vi.mock('../api/sso-admin.api', () => ({ ...admin, adminSsoKey: ['admin', 'sso'] }));
vi.mock('../utils/sso', async (original) => ({ ...(await original<object>()), goTo: sso.goTo, signInWithSso: sso.signIn }));
vi.mock('../utils/webauthn', async (original) => ({ ...(await original<object>()), getPasskey: sso.passkey }));
vi.mock('@/domains/system/api/use-server-capabilities', () => ({ useServerCapabilities: () => ({ supports: () => true }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { StepUpDialog } from '@/domains/admin/components/step-up-dialog';
import SignInTab from './sign-in-tab';
import SsoAdminGroup from './sso-admin-group';

const show = (node: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const inDialog = async () => within(await screen.findByRole('dialog'));

const passwordless = {
	two_factor: { enabled: false, recovery_left: 0 },
	has_password: false,
	passkeys: [{ id: 'k', name: 'Laptop', created_at: '2020-01-01T00:00:00Z' }],
	sso: [{ id: 'p1', name: 'Harbor School', connected: true }],
};

// jsdom has no ResizeObserver; the Radix switch measures itself.
vi.stubGlobal(
	'ResizeObserver',
	class {
		observe() {}
		unobserve() {}
		disconnect() {}
	},
);
beforeAll(() => import('./confirm-without-password'), 30_000);

describe('confirmation', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubGlobal('PublicKeyCredential', class {});
	});

	const dialog = (onSubmit: (v: { password: string }) => Promise<void>) => <StepUpDialog open onOpenChange={() => {}} title="T" description="D" confirmLabel="Go" onSubmit={onSubmit} />;

	it('asks for the password of an account that has one', async () => {
		api.apiGetSecurity.mockResolvedValue({ ...passwordless, has_password: true });
		show(dialog(vi.fn()));
		await waitFor(() => expect(api.apiGetSecurity).toHaveBeenCalled());
		expect(screen.getByLabelText(/Your password/)).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Go' })).toBeDisabled();
		expect(screen.queryByRole('button', { name: /Continue with/ })).not.toBeInTheDocument();
	});

	it('takes a passkey in place of the password and then does the action', async () => {
		api.apiGetSecurity.mockResolvedValue(passwordless);
		api.apiConfirmStart.mockResolvedValue({ options: {}, state: 'st' });
		api.apiConfirmFinish.mockResolvedValue(undefined);
		sso.passkey.mockResolvedValue({ id: 'c' });
		const onSubmit = vi.fn().mockResolvedValue(undefined);
		show(dialog(onSubmit));
		fireEvent.click(await screen.findByRole('button', { name: 'Use a passkey' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ password: '' })));
		expect(api.apiConfirmFinish).toHaveBeenCalledWith('st', { id: 'c' });
		expect(screen.queryByLabelText(/Your password/)).not.toBeInTheDocument();
	});

	it('does not ask again after confirming at the provider', async () => {
		api.apiGetSecurity.mockResolvedValue({ ...passwordless, confirmed: true });
		show(dialog(vi.fn()));
		expect(await screen.findByText("Confirmed it's you")).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /Continue with/ })).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Go' })).toBeEnabled();
	});

	it('offers the connected provider, and says so when it was not confirmed', async () => {
		api.apiGetSecurity.mockResolvedValue(passwordless);
		sso.signIn.mockResolvedValue(undefined);
		show(dialog(vi.fn().mockRejectedValue(new Error('security.errors.confirm_required'))));
		const again = await screen.findByRole('button', { name: 'Continue with Harbor School' });
		press('Go');
		expect(await screen.findByRole('alert')).toHaveTextContent("Confirm it's you first.");
		await act(async () => void fireEvent.click(again));
		expect(sso.signIn).toHaveBeenCalledWith('p1', expect.any(String), undefined);
	});
});

describe('Settings, Sign-in with single sign-on', () => {
	beforeEach(() => vi.clearAllMocks());

	const info = {
		two_factor: { enabled: false, recovery_left: 0 },
		has_password: true,
		sso: [
			{ id: 'p1', name: 'Harbor School', connected: false },
			{ id: 'p2', name: 'Office', connected: true },
		],
	};

	it('connects and goes to the address the server answered', async () => {
		api.apiGetSecurity.mockResolvedValue(info);
		api.apiSsoLink.mockResolvedValue({ url: 'https://chat.example.org/api/sso/link/x' });
		show(<SignInTab />);
		fireEvent.click(await screen.findByRole('button', { name: 'Connect' }));
		const dialog = await inDialog();
		fireEvent.change(dialog.getByLabelText(/Your password/), { target: { value: 'pw' } });
		fireEvent.click(dialog.getByRole('button', { name: 'Connect' }));
		await waitFor(() => expect(sso.goTo).toHaveBeenCalledWith('https://chat.example.org/api/sso/link/x'));
		expect(api.apiSsoLink).toHaveBeenCalledWith('p1', 'pw');
	});

	it('disconnects, and says why the last way in stays', async () => {
		api.apiGetSecurity.mockResolvedValue(info);
		api.apiSsoUnlink.mockRejectedValue(new Error('security.errors.last_sign_in'));
		show(<SignInTab />);
		fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
		const dialog = await inDialog();
		fireEvent.change(dialog.getByLabelText(/Your password/), { target: { value: 'pw' } });
		fireEvent.click(dialog.getByRole('button', { name: 'Disconnect' }));
		expect(await screen.findByRole('alert')).toHaveTextContent('This is your only way to sign in.');
		expect(api.apiSsoUnlink).toHaveBeenCalledWith('p2', 'pw');
	});

	it('sets a password on an account without one', async () => {
		api.apiGetSecurity.mockResolvedValue({ ...info, has_password: false });
		api.apiSetPassword.mockResolvedValue({});
		show(<SignInTab />);
		fireEvent.click(await screen.findByRole('button', { name: 'Set a password' }));
		const dialog = await inDialog();
		await waitFor(() => expect(dialog.queryByLabelText(/Your password/)).not.toBeInTheDocument());
		const save = dialog.getByRole('button', { name: 'Save' });
		fireEvent.change(dialog.getByLabelText(/New Password/i), { target: { value: 'short' } });
		expect(save).toBeDisabled();
		fireEvent.change(dialog.getByLabelText(/New Password/i), { target: { value: 'long enough' } });
		fireEvent.click(save);
		await waitFor(() => expect(api.apiSetPassword).toHaveBeenCalledWith('long enough'));
	});
});

describe('admin single sign-on', () => {
	const provider = { id: 'p1', name: 'Harbor School', issuer: 'https://login.harbor.example', client_id: 'cove-chat', has_secret: true, create_accounts: true, enabled: true, people: 42 };
	const setting = { key: 'security.password_sign_in', value: true, owner_only: false } as never;
	const onChange = vi.fn();
	const group = () => show(<SsoAdminGroup passwords={setting} locked={() => false} onChange={onChange} onChanged={() => {}} />);

	beforeEach(() => {
		vi.clearAllMocks();
		api.apiGetSecurity.mockResolvedValue({ two_factor: { enabled: false, recovery_left: 0 }, has_password: true });
		admin.apiAdminSso.mockResolvedValue({ redirect_uri: 'https://chat.example.org/api/sso/done', available: true, providers: [provider] });
	});

	const confirm = async (label: string) => {
		const dialog = await inDialog();
		fireEvent.change(dialog.getByLabelText(/Your password/), { target: { value: 'pw' } });
		fireEvent.click(dialog.getByRole('button', { name: label }));
	};

	it('lists providers and shows why passwords cannot be turned off', async () => {
		admin.apiAdminSso.mockResolvedValue({ redirect_uri: 'r', available: true, password_off_error: 'admin.errors.sso_off_needs_provider', providers: [provider] });
		group();
		expect(await screen.findByText('Harbor School')).toBeInTheDocument();
		expect(screen.getByText(/42 people/)).toHaveTextContent('login.harbor.example, 42 people');
		expect(screen.getByText('Test a provider first, then you can turn passwords off.')).toBeInTheDocument();
		expect(screen.getByRole('switch', { name: 'Also allow passwords' })).toBeDisabled();
	});

	it('turns passwords off when allowed', async () => {
		group();
		fireEvent.click(await screen.findByRole('switch', { name: 'Also allow passwords' }));
		expect(onChange).toHaveBeenCalledWith(setting, false);
	});

	it('adds a provider and tests it in a new tab', async () => {
		const tab = { opener: {}, location: { href: '' }, close: vi.fn() };
		const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
		admin.apiAddProvider.mockResolvedValue(provider);
		admin.apiTestProvider.mockResolvedValue({ url: 'https://chat.example.org/api/sso/test/x' });
		group();
		fireEvent.click(await screen.findByRole('button', { name: 'Add a sign-in provider' }));
		const dialog = await inDialog();
		expect(dialog.getByText('https://chat.example.org/api/sso/done')).toBeInTheDocument();
		const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
		expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
		fill('Name on the button', 'Office');
		fill('Provider address', 'https://id.example.org');
		fill('Client ID', 'cove');
		fill('Client secret', 's3cret');

		press('Test');
		await confirm('Test');
		await waitFor(() => expect(tab.location.href).toBe('https://chat.example.org/api/sso/test/x'));
		expect(tab.opener).toBeNull();
		expect(admin.apiTestProvider).toHaveBeenCalledWith({ id: undefined, issuer: 'https://id.example.org', client_id: 'cove', client_secret: 's3cret' }, 'pw');

		await waitFor(() => expect(screen.getByLabelText('Name on the button')).toHaveValue('Office'));
		press('Save');
		await confirm('Save');
		await waitFor(() =>
			expect(admin.apiAddProvider).toHaveBeenCalledWith({ name: 'Office', issuer: 'https://id.example.org', client_id: 'cove', client_secret: 's3cret', create_accounts: true }, 'pw'),
		);
		open.mockRestore();
	});

	it('keeps the saved secret on edit and removes a provider', async () => {
		admin.apiEditProvider.mockResolvedValue(provider);
		admin.apiRemoveProvider.mockResolvedValue(undefined);
		group();
		const menu = async (item: string) => {
			fireEvent.keyDown(await screen.findByRole('button', { name: 'Options for Harbor School' }), { key: 'Enter' });
			fireEvent.click(await screen.findByRole('menuitem', { name: item }));
		};
		await menu('Edit');
		expect(await screen.findByLabelText('Client secret')).toHaveValue('');
		press('Save');
		await confirm('Save');
		await waitFor(() => expect(admin.apiEditProvider).toHaveBeenCalled());
		expect(admin.apiEditProvider.mock.calls[0][1]).not.toHaveProperty('client_secret');
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

		await menu('Remove');
		await confirm('Remove');
		await waitFor(() => expect(admin.apiRemoveProvider).toHaveBeenCalledWith('p1', 'pw'));
	});
});
