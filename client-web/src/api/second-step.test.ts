import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/wails', () => ({ isWails: () => true }));
vi.mock('@/lib/desktop-session', () => ({ getDesktopToken: () => 'bearer-1' }));
vi.mock('../wailsjs/go/main/App', () => ({ AppVersion: async () => '1.2.3' }));

import { useProtectionStore } from '@/domains/sign-in/store/protection.store';
import { apiAppSignIn, apiPasskeyFinish } from '@/domains/sign-in/api/sign-in.api';
import { APIError, apiClient, apiSecondStep, secondStepChallenge } from './client';

const answer = (status: number, data: unknown) => {
	const seen: { headers?: Record<string, unknown>; body?: unknown } = {};
	apiClient.defaults.adapter = async (config) => {
		seen.headers = config.headers.toJSON();
		seen.body = JSON.parse(config.data as string);
		const response = { data, status, statusText: '', headers: {}, config };
		if (status < 300) return response;
		const { AxiosError } = await import('axios');
		throw new AxiosError('failed', undefined, config, {}, response);
	};
	return seen;
};

afterEach(() => vi.restoreAllMocks());

describe('second sign-in step', () => {
	it('sends the challenge and code with the desktop device headers', async () => {
		const seen = answer(200, { id: 'u' });
		await apiSecondStep('ch', '123456');
		expect(seen.body).toEqual({ challenge: 'ch', code: '123456' });
		expect(seen.headers).toMatchObject({ Authorization: 'Bearer bearer-1', 'X-Cove-App': 'Cove Desktop 1.2.3' });
		expect(seen.headers?.['X-Cove-Device']).toMatch(/^Cove Desktop on /);
	});

	it('does not sign the user out on a wrong code', async () => {
		const unauthorized = vi.fn();
		window.addEventListener('auth:unauthorized', unauthorized);
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		answer(401, { error: 'auth.errors.invalid_code' });
		await expect(apiSecondStep('ch', '000000')).rejects.toThrow('auth.errors.invalid_code');
		expect(unauthorized).not.toHaveBeenCalled();
		window.removeEventListener('auth:unauthorized', unauthorized);
	});

	it('keeps passkeys, codes and verifiers out of the log and the session', async () => {
		const unauthorized = vi.fn();
		window.addEventListener('auth:unauthorized', unauthorized);
		const logs = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'debug')].map((s) => s.mockImplementation(() => {}));
		answer(401, { error: 'auth.errors.app_code_invalid' });
		await expect(apiAppSignIn('secret-code', 'secret-verifier')).rejects.toThrow('auth.errors.app_code_invalid');
		answer(401, { error: 'auth.errors.passkey_failed' });
		await expect(apiPasskeyFinish('secret-state', { id: 'secret-credential' } as never)).rejects.toThrow('auth.errors.passkey_failed');
		apiClient.defaults.adapter = async (config) => {
			const { AxiosError } = await import('axios');
			throw new AxiosError('offline', undefined, config);
		};
		await expect(apiClient.post('/api/me/passkeys/start', { password: 'secret-password' })).rejects.toThrow('offline');
		expect(JSON.stringify(logs.map((s) => s.mock.calls))).not.toContain('secret');
		expect(unauthorized).not.toHaveBeenCalled();
		window.removeEventListener('auth:unauthorized', unauthorized);
	});

	it('hands protection_required from any request to the gate, once, without logging or signing out', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const unauthorized = vi.fn();
		window.addEventListener('auth:unauthorized', unauthorized);
		answer(403, { error: 'security.errors.protection_required' });
		await expect(apiClient.post('/api/anything', {})).rejects.toThrow('security.errors.protection_required');
		const first = useProtectionStore.getState().refusedAt;
		expect(first).not.toBeNull();
		await expect(apiClient.post('/api/other', {})).rejects.toBeInstanceOf(APIError);
		expect(useProtectionStore.getState().refusedAt).toBe(first);
		expect(log).not.toHaveBeenCalled();
		expect(unauthorized).not.toHaveBeenCalled();
		window.removeEventListener('auth:unauthorized', unauthorized);
	});

	it('reads the challenge only from the second-step answer and never logs it', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		answer(403, { error: 'auth.errors.second_step_required', challenge: 'very-secret-challenge' });
		const err = await apiClient.post('/api/login', {}).catch((e) => e);
		expect(secondStepChallenge(err)).toBe('very-secret-challenge');
		expect(JSON.stringify(log.mock.calls)).not.toContain('very-secret-challenge');
		expect(secondStepChallenge(new APIError(403, 'x', { error: 'forbidden', challenge: 'c' }))).toBeNull();
		expect(secondStepChallenge(new Error('nope'))).toBeNull();
	});
});
