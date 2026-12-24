import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import '@/i18n';
import '../strings/register';

const h = vi.hoisted(() => ({
	capability: true,
	mine: { address: '', confirmed: false, enabled: false, wait_minutes: 60, only_direct: true } as Record<string, unknown>,
	server: {} as Record<string, unknown>,
	set: vi.fn(),
	confirm: vi.fn(),
	update: vi.fn(),
	remove: vi.fn(),
	save: vi.fn(),
	test: vi.fn(),
}));
vi.mock('@/domains/system/api/use-server-capabilities', () => ({
	SERVER_VERSION_KEY: ['server-version'],
	useServerCapabilities: () => ({ supports: () => h.capability }),
}));
vi.mock('@/domains/sign-in/lazy', () => ({ lazySignIn: () => () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../api/email.api', () => ({
	myEmailKey: ['me', 'email'],
	mailServerKey: ['admin', 'email'],
	apiGetMyEmail: async () => h.mine,
	apiGetMailServer: async () => h.server,
	apiSetMyEmail: h.set,
	apiConfirmMyEmail: h.confirm,
	apiUpdateMyEmail: h.update,
	apiDeleteMyEmail: h.remove,
	apiSaveMailServer: h.save,
	apiTestMailServer: h.test,
}));

import { EmailAdminGroup } from './email-admin-group';
import { EmailAlertsSection } from './email-alerts-section';

const show = (node: React.ReactNode) =>
	render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);

const base = { address: '', confirmed: false, enabled: false, wait_minutes: 60, only_direct: true };
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
	vi.clearAllMocks();
	h.capability = true;
	h.mine = base;
});

describe('email alerts of a person', () => {
	it('shows nothing when the server sends no email', () => {
		h.capability = false;
		const { container } = show(<EmailAlertsSection />);
		expect(container).toBeEmptyDOMElement();
	});

	it('adds an address with the password, then takes the code', async () => {
		const unconfirmed = { ...base, address: 'sara@example.com' };
		h.set.mockResolvedValue(unconfirmed);
		h.confirm.mockRejectedValueOnce(new Error('email.errors.code')).mockResolvedValueOnce({ ...unconfirmed, confirmed: true, enabled: true });
		show(<EmailAlertsSection />);

		fireEvent.click(await screen.findByRole('switch', { name: 'Email me when I miss messages' }));
		type(/Email address/, ' sara@example.com ');
		type(/Your password/, 'secret-pw');
		press('Send code');
		await waitFor(() => expect(h.set).toHaveBeenCalledWith('sara@example.com', 'secret-pw', expect.any(String)));

		expect(await screen.findByText('We sent a 6-digit code to sara@example.com.')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: /Send it again in \d+ s/ })).toBeDisabled();
		type('Code', '111111');
		expect(await screen.findByText('That code is not right.')).toBeInTheDocument();
		type('Code', '222222');
		expect(await screen.findByText('Wait before sending')).toBeInTheDocument();
		expect(screen.getByRole('switch', { name: 'Email me when I miss messages' })).toBeChecked();
		expect(screen.queryByText('Check your email')).not.toBeInTheDocument();
	});

	it('allows a new code at once when the old one has expired', async () => {
		h.mine = { ...base, address: 'sara@example.com' };
		h.confirm.mockRejectedValue(new Error('email.errors.code_expired'));
		show(<EmailAlertsSection />);
		type((await screen.findByLabelText('Code')) && 'Code', '111111');
		expect(await screen.findByText('That code no longer works. Send it again.')).toBeInTheDocument();
		press('Send it again');
		expect(screen.getByLabelText(/Email address/)).toHaveValue('sara@example.com');
	});

	it('keeps the dialog open with the error', async () => {
		h.set.mockRejectedValue(new Error('email.errors.limit'));
		show(<EmailAlertsSection />);
		fireEvent.click(await screen.findByRole('switch'));
		type(/Email address/, 'sara@example.com');
		type(/Your password/, 'secret-pw');
		press('Send code');
		expect(await screen.findByText('Too many emails for now. Try again later.')).toBeInTheDocument();
	});

	it('changes the choices', async () => {
		h.mine = { ...base, address: 'sara@example.com', confirmed: true, enabled: true };
		h.update.mockResolvedValue({ ...h.mine, only_direct: false });
		show(<EmailAlertsSection />);
		fireEvent.click(await screen.findByRole('switch', { name: 'Only direct messages and mentions' }));
		await waitFor(() => expect(h.update).toHaveBeenCalledWith({ only_direct: false }));
		await waitFor(() => expect(screen.getByRole('switch', { name: 'Only direct messages and mentions' })).not.toBeChecked());
	});

	it('says when the mail server refused the address', async () => {
		h.mine = { ...base, address: 'sara@example.com', confirmed: true, problem: 'refused' };
		h.update.mockResolvedValue(h.mine);
		show(<EmailAlertsSection />);
		expect(await screen.findByText('The mail server refused this address.')).toBeInTheDocument();
		fireEvent.click(screen.getByRole('switch', { name: 'Email me when I miss messages' }));
		await waitFor(() => expect(h.update).toHaveBeenCalledWith({ enabled: true }));
	});
});

describe('the mail server form', () => {
	const server = {
		enabled: false,
		host: 'mail.harbor.example',
		port: 587,
		security: 'starttls',
		username: 'cove@harbor.example',
		from: 'Cove <cove@harbor.example>',
		server_url: 'https://chat.harbor.example',
		has_password: true,
	};

	it('tests, then saves without sending the saved mail password', async () => {
		h.server = server;
		h.test.mockResolvedValue({ sent_at: '2026-12-24T14:20:00Z' });
		h.save.mockResolvedValue({ ...server, enabled: true, tested_at: '2026-12-24T14:20:00Z' });
		show(<EmailAdminGroup />);

		fireEvent.click(await screen.findByRole('switch', { name: 'Email alerts' }));
		press('Send a test email');
		type(/Send to/, 'me@harbor.example');
		type(/Your password/, 'secret-pw');
		fireEvent.click(screen.getAllByRole('button', { name: 'Send a test email' }).at(-1)!);
		await waitFor(() => expect(h.test).toHaveBeenCalled());
		expect(h.test.mock.calls[0][0]).toMatchObject({ to: 'me@harbor.example', password: 'secret-pw', host: server.host });
		expect(await screen.findByText(/Test sent to you at/)).toBeInTheDocument();

		press('Save');
		type(/Your password/, 'secret-pw');
		fireEvent.click(screen.getAllByRole('button', { name: 'Save' }).at(-1)!);
		await waitFor(() => expect(h.save).toHaveBeenCalled());
		expect(h.save.mock.calls[0][0]).toMatchObject({ enabled: true, password: 'secret-pw' });
		expect(h.save.mock.calls[0][0]).not.toHaveProperty('smtp_password');
	});

	it('shows why a test failed and why a save was refused', async () => {
		h.server = server;
		h.test.mockRejectedValue(new Error('email.errors.auth'));
		h.save.mockRejectedValue(new Error('email.errors.test_first'));
		show(<EmailAdminGroup />);

		fireEvent.click(await screen.findByRole('switch', { name: 'Email alerts' }));
		press('Send a test email');
		type(/Send to/, 'me@harbor.example');
		type(/Your password/, 'secret-pw');
		fireEvent.click(screen.getAllByRole('button', { name: 'Send a test email' }).at(-1)!);
		expect(await screen.findByText('The mail server did not accept the username or password.')).toBeInTheDocument();
		press('Cancel');

		press('Save');
		type(/Your password/, 'secret-pw');
		fireEvent.click(screen.getAllByRole('button', { name: 'Save' }).at(-1)!);
		expect(await screen.findByText('Send a test email with these settings first.')).toBeInTheDocument();
	});
});
