import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import '@/i18n';
import '../strings/register';
import type { SecurityInfo } from '../api/sign-in.api';

const api = vi.hoisted(() => ({
	apiGetSecurity: vi.fn(),
	apiTwoFactorSetup: vi.fn(),
	apiTwoFactorEnable: vi.fn(),
	apiTwoFactorDisable: vi.fn(),
	apiNewRecoveryCodes: vi.fn(),
	apiStartPasskey: vi.fn(),
	apiAddPasskey: vi.fn(),
	apiRemovePasskey: vi.fn(),
}));
const server = vi.hoisted(() => ({ capabilities: [] as string[], create: vi.fn() }));
vi.mock('@/domains/system/api/use-server-capabilities', () => ({
	useServerCapabilities: () => ({ supports: (name: string) => server.capabilities.includes(name) }),
}));
vi.mock('../utils/webauthn', async (original) => ({ ...(await original<object>()), createPasskey: server.create }));
vi.mock('../api/sign-in.api', () => ({ ...api, securityKey: ['security'] }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { toast } from 'sonner';
import SignInTab from './sign-in-tab';

const CODES = Array.from({ length: 10 }, (_, i) => `aaaa-bbb${i}`);
const off: SecurityInfo = { two_factor: { enabled: false, recovery_left: 0 } };
const on: SecurityInfo = { two_factor: { enabled: true, recovery_left: 8 }, password_changed_at: '2020-10-14T10:00:00Z' };

const show = () =>
	render(
		<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
			<SignInTab />
		</QueryClientProvider>,
	);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const password = async (confirm: string) => {
	const dialog = await screen.findByRole('dialog');
	fireEvent.change(within(dialog).getByLabelText(/Your password/), { target: { value: 'pw' } });
	fireEvent.click(within(dialog).getByRole('button', { name: confirm }));
};

describe('SignInTab', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		api.apiGetSecurity.mockResolvedValue(off);
		api.apiTwoFactorSetup.mockResolvedValue({ secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/Cove:sara?secret=JBSWY3DPEHPK3PXP&issuer=Cove' });
		api.apiTwoFactorEnable.mockResolvedValue({ recovery_codes: CODES });
		api.apiNewRecoveryCodes.mockResolvedValue({ recovery_codes: CODES });
		api.apiTwoFactorDisable.mockResolvedValue(undefined);
	});

	it('shows the off state without a recovery row or a changed date', async () => {
		show();
		expect(await screen.findByText('Off. Adds a code after your password.')).toBeInTheDocument();
		expect(screen.queryByText('Recovery codes')).not.toBeInTheDocument();
		expect(screen.queryByText(/^Changed /)).not.toBeInTheDocument();
	});

	it('shows codes left and when the password changed', async () => {
		api.apiGetSecurity.mockResolvedValue(on);
		show();
		expect(await screen.findByText('8 of 10 left. Use one if you lose your phone.')).toBeInTheDocument();
		expect(screen.getByText('Changed Oct 14, 2020')).toBeInTheDocument();
	});

	it('sets up: password, QR, code, then the recovery codes', async () => {
		show();
		await screen.findByText('Authenticator app');
		press('Set up');
		await password('Confirm');
		expect(await screen.findByRole('img', { name: 'QR code for your authenticator app' })).toBeInTheDocument();
		expect(api.apiTwoFactorSetup).toHaveBeenCalledWith('pw');
		const turnOn = screen.getByRole('button', { name: 'Turn on' });
		expect(turnOn).toBeDisabled();

		api.apiTwoFactorEnable.mockRejectedValueOnce(new Error('auth.errors.invalid_code'));
		const input = screen.getByLabelText('6-digit code') as HTMLInputElement;
		await waitFor(() => expect(input).toHaveFocus());
		fireEvent.change(input, { target: { value: '111111' } });
		fireEvent.click(turnOn);
		expect(await screen.findByRole('alert')).toHaveTextContent("That code isn't right. Try again.");
		expect(input.value).toBe('');
		expect(input).toHaveFocus();

		fireEvent.change(input, { target: { value: '222222' } });
		expect(api.apiTwoFactorEnable).toHaveBeenCalledTimes(1);
		press('Turn on');
		expect(await screen.findByText('aaaa-bbb0')).toBeInTheDocument();
		expect(api.apiTwoFactorEnable).toHaveBeenLastCalledWith('222222');
		expect(screen.getAllByRole('listitem')).toHaveLength(10);
	});

	it('copies the key and shows it', async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.assign(navigator, { clipboard: { writeText } });
		show();
		await screen.findByText('Authenticator app');
		press('Set up');
		await password('Confirm');
		fireEvent.click(await screen.findByRole('button', { name: "Can't scan? Copy the key" }));
		expect(writeText).toHaveBeenCalledWith('JBSWY3DPEHPK3PXP');
		expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument();
	});

	it('closes setup when it expired', async () => {
		api.apiTwoFactorEnable.mockRejectedValue(new Error('security.errors.setup_expired'));
		show();
		await screen.findByText('Authenticator app');
		press('Set up');
		await password('Confirm');
		fireEvent.change(await screen.findByLabelText('6-digit code'), { target: { value: '111111' } });
		press('Turn on');
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(toast.error).toHaveBeenCalledWith('Setup took too long. Start again.');
	});

	it('keeps the recovery codes open until Done, and copies and downloads them', async () => {
		api.apiGetSecurity.mockResolvedValue(on);
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.assign(navigator, { clipboard: { writeText } });
		URL.createObjectURL = vi.fn(() => 'blob:codes');
		URL.revokeObjectURL = vi.fn();
		const names: string[] = [];
		const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
			names.push(this.download);
		});
		show();
		await screen.findByText('Recovery codes');
		press('New codes');
		await password('Confirm');
		await screen.findByText('aaaa-bbb9');
		expect(api.apiNewRecoveryCodes).toHaveBeenCalledWith('pw');

		fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
		expect(screen.getByText('aaaa-bbb9')).toBeInTheDocument();
		press('Copy');
		expect(writeText).toHaveBeenCalledWith(`${CODES.join('\n')}\n`);
		press('Download');
		await waitFor(() => expect(names).toEqual(['cove-recovery-codes.txt']));
		press('Done');
		await waitFor(() => expect(screen.queryByText('aaaa-bbb9')).not.toBeInTheDocument());
		click.mockRestore();
	});

	it('turns off with the password and refreshes', async () => {
		api.apiGetSecurity.mockResolvedValueOnce(on).mockResolvedValue(off);
		show();
		await screen.findByText('Recovery codes');
		press('Turn off');
		await password('Turn off');
		expect(await screen.findByText('Off. Adds a code after your password.')).toBeInTheDocument();
		expect(api.apiTwoFactorDisable).toHaveBeenCalledWith('pw');
	});

	it('keeps the password dialog open with the message on a wrong password', async () => {
		api.apiGetSecurity.mockResolvedValue(on);
		api.apiTwoFactorDisable.mockRejectedValue(new Error('admin.errors.password_invalid'));
		show();
		await screen.findByText('Recovery codes');
		press('Turn off');
		await password('Turn off');
		expect(await screen.findByRole('alert')).toHaveTextContent('Wrong password.');
		expect(screen.getByRole('dialog')).toBeInTheDocument();
	});

	it('opens the change-password form from the Password row', async () => {
		show();
		await screen.findByText('Authenticator app');
		press('Change');
		expect(await screen.findByLabelText('New Password')).toBeInTheDocument();
		expect(screen.getByLabelText('Current password')).toBeInTheDocument();
	});

	it('shows no passkey section without the capability', async () => {
		show();
		await screen.findByText('Authenticator app');
		expect(screen.queryByText('Passkeys')).not.toBeInTheDocument();
	});

	it('lists, adds and removes passkeys', async () => {
		server.capabilities = ['passkeys'];
		vi.stubGlobal('PublicKeyCredential', class {});
		api.apiGetSecurity.mockResolvedValue({ ...off, passkeys: [{ id: 'p1', name: 'Laptop', created_at: '2020-12-03T10:00:00Z', last_used_at: new Date().toISOString() }] });
		api.apiStartPasskey.mockResolvedValue({ options: {}, state: 'st' });
		api.apiRemovePasskey.mockResolvedValue(undefined);
		server.create.mockResolvedValue({ authenticatorAttachment: 'cross-platform', response: { transports: ['usb'] } });
		show();
		expect(await screen.findByText('Added Dec 3, 2020, used today')).toBeInTheDocument();
		press('Add a passkey');
		await password('Confirm');
		await waitFor(() => expect(api.apiAddPasskey).toHaveBeenCalledWith('st', expect.anything(), 'Security key'));
		expect(api.apiStartPasskey).toHaveBeenCalledWith('pw');
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

		// A closed device prompt saves nothing and says nothing.
		api.apiAddPasskey.mockClear();
		server.create.mockRejectedValue(new DOMException('x', 'NotAllowedError'));
		press('Add a passkey');
		await password('Confirm');
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(api.apiAddPasskey).not.toHaveBeenCalled();

		press('Remove Laptop');
		await password('Remove');
		await waitFor(() => expect(api.apiRemovePasskey).toHaveBeenCalledWith('p1', 'pw'));
		server.capabilities = [];
		vi.unstubAllGlobals();
	});
});
