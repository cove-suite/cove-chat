import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/wails', () => ({ isWails: () => true }));
vi.mock('@/lib/desktop-session', () => ({ getDesktopToken: () => 'bearer-1' }));
vi.mock('../wailsjs/go/main/App', () => ({ AppVersion: async () => '1.2.3' }));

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
