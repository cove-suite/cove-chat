import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import '@/i18n';

const h = vi.hoisted(() => ({ login: vi.fn(), completeSecondStep: vi.fn(), completeSignIn: vi.fn(), capabilities: [] as string[], start: vi.fn(), finish: vi.fn(), get: vi.fn(), signIn: undefined as undefined | { password: boolean; sso: { id: string; name: string }[] }, goTo: vi.fn() }));
vi.mock('@/domains/system/api/use-server-capabilities', () => ({
	useServerCapabilities: () => ({ supports: (name: string) => h.capabilities.includes(name), signIn: h.signIn }),
}));
vi.mock('@/domains/sign-in/api/sign-in.api', () => ({ apiPasskeyStart: h.start, apiPasskeyFinish: h.finish, apiAppSignIn: vi.fn() }));
vi.mock('@/domains/sign-in/utils/webauthn', () => ({ getPasskey: h.get, isPromptClosed: (e: { name?: string }) => e?.name === 'NotAllowedError' }));
vi.mock('@/domains/auth/api/use-get-server-info', () => ({ useGetServerInfo: () => ({ data: undefined }) }));
vi.mock('@/domains/sign-in/utils/sso', async (original) => ({
	...(await original<typeof import('@/domains/sign-in/utils/sso')>()),
	signInWithSso: h.goTo,
}));
vi.mock('@/store/store', () => ({
	useAuthStore: (select: (s: unknown) => unknown) => select({ login: h.login, completeSecondStep: h.completeSecondStep, completeSignIn: h.completeSignIn }),
}));

import { APIError, AuthError } from '@/api/client';
import LoginPage from './LoginPage';

const needsCode = () => new APIError(403, 'auth.errors.second_step_required', { error: 'auth.errors.second_step_required', challenge: 'ch-1' });

const signIn = async () => {
	render(
		<MemoryRouter>
			<LoginPage />
		</MemoryRouter>,
	);
	fireEvent.change(screen.getByLabelText(/Username/), { target: { value: 'sara' } });
	fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'secret-pw' } });
	fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
};
const codeField = async () => (await screen.findByLabelText('6-digit code')) as HTMLInputElement;
const enter = async (input: HTMLInputElement, value: string) => {
	await act(async () => {
		fireEvent.change(input, { target: { value } });
	});
};

describe('LoginPage second step', () => {
	beforeEach(() => {
		h.login.mockReset().mockRejectedValue(needsCode());
		h.completeSecondStep.mockReset().mockResolvedValue(undefined);
	});

	it('shows "Enter your code" in place of the form and sends six digits by itself', async () => {
		await signIn();
		const input = await codeField();
		expect(screen.getByText('Enter your code')).toBeInTheDocument();
		expect(screen.queryByLabelText(/Username/)).not.toBeInTheDocument();
		await enter(input, '123456');
		expect(h.completeSecondStep).toHaveBeenCalledWith('ch-1', '123456');
	});

	it.each([
		[new AuthError('auth.errors.invalid_code'), "That code isn't right. Try again."],
		[new APIError(429, 'auth.errors.too_many_attempts'), 'Too many failed attempts for this account. Try again in a few minutes.'],
		[new Error('Network Error'), 'Login failed'],
	])('shows the error, clears the field and keeps focus', async (error, message) => {
		h.completeSecondStep.mockRejectedValue(error);
		await signIn();
		const input = await codeField();
		await enter(input, '000000');
		expect(screen.getByRole('alert')).toHaveTextContent(message);
		expect(input.value).toBe('');
		expect(input).toHaveFocus();
		expect(input).toHaveAttribute('aria-invalid', 'true');
	});

	it('goes back to the password form when the challenge expired', async () => {
		h.completeSecondStep.mockRejectedValue(new AuthError('auth.errors.challenge_expired'));
		await signIn();
		await enter(await codeField(), '000000');
		expect(screen.getByText('You took too long. Sign in again.')).toBeInTheDocument();
		expect((screen.getByLabelText(/^Password/) as HTMLInputElement).value).toBe('');
	});

	it('goes back to the password form from the code step', async () => {
		await signIn();
		await codeField();
		fireEvent.click(screen.getByRole('button', { name: 'Back' }));
		expect(screen.getByLabelText(/Username/)).toBeInTheDocument();
		expect((screen.getByLabelText(/^Password/) as HTMLInputElement).value).toBe('');
	});

	it('takes a recovery code in one text field and switches back', async () => {
		await signIn();
		await codeField();
		fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code' }));
		fireEvent.change(screen.getByLabelText('Recovery code'), { target: { value: ' k4mt-9wzp ' } });
		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
		});
		expect(h.completeSecondStep).toHaveBeenCalledWith('ch-1', 'k4mt-9wzp');
		fireEvent.click(screen.getByRole('button', { name: 'Use your authenticator app' }));
		expect(screen.getByLabelText('6-digit code')).toBeInTheDocument();
	});

	it('shows a wrong password as before', async () => {
		h.login.mockRejectedValue(new AuthError('auth.errors.invalid_credentials'));
		await signIn();
		await waitFor(() => expect(screen.getByText('The username or password you entered is incorrect')).toBeInTheDocument());
		expect(screen.queryByText('Enter your code')).not.toBeInTheDocument();
	});
});

describe('LoginPage passkeys', () => {
	beforeAll(() => import('@/domains/sign-in/components/passkey-login'), 30_000);
	beforeEach(() => {
		h.capabilities = ['passkeys'];
		vi.stubGlobal('PublicKeyCredential', class {});
		h.start.mockReset().mockResolvedValue({ options: {}, state: 'st' });
		h.finish.mockReset().mockResolvedValue({ id: 'u' });
		h.get.mockReset().mockResolvedValue({ id: 'cred' });
		h.completeSignIn.mockReset();
	});
	afterEach(() => {
		h.capabilities = [];
		vi.unstubAllGlobals();
	});

	const open = () =>
		render(
			<MemoryRouter>
				<LoginPage />
			</MemoryRouter>,
		);

	it('is not offered without the capability', () => {
		h.capabilities = [];
		open();
		expect(screen.queryByRole('button', { name: 'Sign in with a passkey' })).not.toBeInTheDocument();
	});

	it('signs in without a username, stays quiet on a closed prompt and shows one line on failure', async () => {
		open();
		const button = await screen.findByRole('button', { name: 'Sign in with a passkey' });
		h.get.mockRejectedValueOnce(new DOMException('x', 'NotAllowedError'));
		await act(async () => void fireEvent.click(button));
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		h.finish.mockRejectedValueOnce(new AuthError('auth.errors.passkey_failed'));
		await act(async () => void fireEvent.click(button));
		expect(screen.getByRole('alert')).toHaveTextContent("Passkey sign-in didn't work. Try again.");
		await act(async () => void fireEvent.click(button));
		expect(h.start).toHaveBeenLastCalledWith(undefined);
		expect(h.completeSignIn).toHaveBeenCalledWith({ id: 'u' });
	});

	it('takes a passkey as the only second step, with no code boxes', async () => {
		h.login.mockReset().mockRejectedValue(new APIError(403, 'auth.errors.second_step_required', { error: 'auth.errors.second_step_required', challenge: 'ch-2', methods: ['passkey'] }));
		await signIn();
		expect(await screen.findByText('Use your passkey')).toBeInTheDocument();
		expect(screen.queryByLabelText('6-digit code')).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Use a recovery code' })).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
		await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' })));
		expect(h.start).toHaveBeenCalledWith('ch-2');
		expect(h.completeSignIn).toHaveBeenCalled();
	});

	it('offers a passkey next to the code', async () => {
		h.login.mockReset().mockRejectedValue(new APIError(403, 'auth.errors.second_step_required', { error: 'auth.errors.second_step_required', challenge: 'ch-3', methods: ['code', 'passkey'] }));
		await signIn();
		expect(await screen.findByLabelText('6-digit code')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Use a passkey' })).toBeInTheDocument();
	});
});

describe('LoginPage single sign-on', () => {
	beforeAll(() => Promise.all([import('@/domains/sign-in/components/sso-login'), import('@/domains/sign-in/components/sso-error')]), 30_000);
	beforeEach(() => {
		h.capabilities = ['passkeys'];
		h.signIn = { password: true, sso: [{ id: 'p1', name: 'Harbor School' }] };
		vi.stubGlobal('PublicKeyCredential', class {});
		h.goTo.mockReset().mockResolvedValue(undefined);
	});
	afterEach(() => {
		h.capabilities = [];
		h.signIn = undefined;
		vi.unstubAllGlobals();
	});

	const Where = () => <output data-testid="where">{useLocation().search}</output>;
	const open = (address = '/login') =>
		render(
			<MemoryRouter initialEntries={[address]}>
				<LoginPage />
				<Where />
			</MemoryRouter>,
		);

	it('puts the provider first, then the passkey, then the way to the form', async () => {
		open();
		const provider = await screen.findByRole('button', { name: 'Continue with Harbor School' });
		const passkey = await screen.findByRole('button', { name: 'Sign in with a passkey' });
		const form = screen.getByRole('button', { name: 'Use a username and password' });
		expect(provider.compareDocumentPosition(passkey)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
		expect(passkey.compareDocumentPosition(form)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
		expect(screen.queryByLabelText(/Username/)).not.toBeInTheDocument();
		await act(async () => void fireEvent.click(provider));
		expect(h.goTo).toHaveBeenCalledWith('p1', expect.any(String), undefined);
		fireEvent.click(form);
		expect(screen.getByLabelText(/Username/)).toBeInTheDocument();
		expect(screen.getByRole('link', { name: /Register/i })).toBeInTheDocument();
	});

	it('with passwords off offers the form to the server owner only, without sign-up', async () => {
		h.signIn = { password: false, sso: [{ id: 'p1', name: 'Harbor School' }] };
		open();
		fireEvent.click(await screen.findByRole('button', { name: 'Server owner' }));
		expect(screen.getByLabelText(/Username/)).toBeInTheDocument();
		expect(document.querySelector('a[href="/register"]')).toBeNull();
	});

	it('stays as before without providers', () => {
		h.signIn = { password: true, sso: [] };
		open();
		expect(screen.getByLabelText(/Username/)).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /Continue with/ })).not.toBeInTheDocument();
	});

	it.each([
		['auth.errors.sso_no_account', "There's no account here for you yet. Ask an admin."],
		['auth.errors.invalid_credentials', 'Single sign-on failed. Try again.'],
		['<img src=x>', 'Single sign-on failed. Try again.'],
	])('shows only a known message for %s and cleans the address', async (code, message) => {
		open(`/login?sso_error=${encodeURIComponent(code)}`);
		expect(await screen.findByText(message)).toBeInTheDocument();
		expect(screen.getByTestId('where')).toHaveTextContent(/^$/);
	});
});
