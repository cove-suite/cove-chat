import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import '@/i18n';
import '../strings/register';

const h = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../utils/webauthn', async (original) => ({ ...(await original<object>()), getPasskey: h.get }));
vi.mock('@/domains/themes/utils/theme-engine', () => ({ getThemeEngine: () => ({ apply: vi.fn() }) }));

import { useAuthStore } from '@/store/store';
import { appSignInTarget, parseAppSignIn } from '../utils/app-sign-in';
import AppSignInPage from './app-sign-in-page';

const challenge = 'c'.repeat(43);
const state = 's'.repeat(22);
const link = (to: string, extra = '') => `?challenge=${challenge}&state=${state}&to=${to}${extra}`;

describe('app sign-in address', () => {
	it('accepts only a port from 1024 to 65535 or android', () => {
		for (const to of ['1024', '65535', 'android']) expect(parseAppSignIn(link(to))).not.toBeNull();
		for (const to of ['1023', '65536', '80', '0x500', '01024', '4000.5', 'iphone', 'https://evil.example', 'evil.example:4000', '']) {
			expect(parseAppSignIn(link(to))).toBeNull();
		}
		expect(parseAppSignIn(link('4000', '&to=5000'))).toBeNull();
		expect(parseAppSignIn(`?state=${state}&to=4000`)).toBeNull();
		expect(parseAppSignIn(`?challenge=${challenge}&to=4000`)).toBeNull();
		expect(parseAppSignIn(`?challenge=short&state=${state}&to=4000`)).toBeNull();
		expect(parseAppSignIn(`?challenge=${challenge}&state=a%26b%3Dc%20d%20e%20f%20g%20h%20i&to=4000`)).toBeNull();
	});

	it('builds only the two targets', () => {
		expect(appSignInTarget(parseAppSignIn(link('4000'))!, 'a&b')).toBe(`http://127.0.0.1:4000/done?code=a%26b&state=${state}`);
		expect(appSignInTarget(parseAppSignIn(link('android'))!, 'k')).toBe(`intent://sign-in?code=k&state=${state}#Intent;scheme=cove;package=com.cove.chat;end`);
	});
});

describe('AppSignInPage', () => {
	const fetchMock = vi.fn();
	const answer = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });
	const at = (search: string) => window.history.replaceState({}, '', `/app-sign-in${search}`);

	beforeEach(() => {
		vi.stubGlobal('PublicKeyCredential', class {});
		vi.stubGlobal('fetch', fetchMock);
		h.get.mockReset().mockResolvedValue({ id: 'cred' });
		fetchMock
			.mockReset()
			.mockResolvedValueOnce(answer(200, { options: { publicKey: {} }, state: 'st' }))
			.mockResolvedValue(answer(200, { code: 'one-time' }));
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		at('');
	});

	it('gets a code without cookies and goes back to the desktop app, leaving this browser alone', async () => {
		at(link('4000'));
		const go = vi.fn();
		const unauthorized = vi.fn();
		window.addEventListener('auth:unauthorized', unauthorized);
		const before = useAuthStore.getState();
		render(<AppSignInPage go={go} />);
		fireEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }));
		expect(await screen.findByText('You can go back to the Cove app.')).toBeInTheDocument();
		expect(go).toHaveBeenCalledExactlyOnceWith(`http://127.0.0.1:4000/done?code=one-time&state=${state}`);
		for (const [, init] of fetchMock.mock.calls) expect(init.credentials).toBe('omit');
		expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ state: 'st', credential: { id: 'cred' }, app: { challenge } });
		expect(useAuthStore.getState()).toBe(before);
		expect(unauthorized).not.toHaveBeenCalled();
		window.removeEventListener('auth:unauthorized', unauthorized);
	});

	it('shows a failure in one line and says nothing for a closed prompt', async () => {
		at(link('4000'));
		const go = vi.fn();
		h.get.mockRejectedValueOnce(new DOMException('x', 'NotAllowedError'));
		render(<AppSignInPage go={go} />);
		const button = screen.getByRole('button', { name: 'Sign in with a passkey' });
		fireEvent.click(button);
		await waitFor(() => expect(button).toBeEnabled());
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();

		fetchMock.mockReset().mockResolvedValue(answer(401, { error: 'auth.errors.passkey_failed' }));
		fireEvent.click(button);
		expect(await screen.findByRole('alert')).toHaveTextContent("Passkey sign-in didn't work. Try again.");
		expect(go).not.toHaveBeenCalled();
	});

	it('refuses any other target with a short error and no button', () => {
		at(link('https://evil.example'));
		render(<AppSignInPage />);
		expect(screen.getByRole('alert')).toHaveTextContent("This sign-in link isn't valid.");
		expect(screen.queryByRole('button')).not.toBeInTheDocument();
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
