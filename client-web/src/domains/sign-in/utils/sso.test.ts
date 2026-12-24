import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ answer: vi.fn(), completeSignIn: vi.fn(), user: undefined as { id: string } | undefined }));
vi.mock('@/utils/wails', () => ({ isWails: () => true }));
vi.mock('@/wailsjs/go/main/App', () => ({ AppSignIn: () => Promise.resolve({ code: 'c', verifier: 'v' }) }));
vi.mock('../api/sign-in.api', () => ({ apiAppSignIn: mocks.answer }));
vi.mock('@/store/store', () => ({ useAuthStore: { getState: () => ({ user: mocks.user, completeSignIn: mocks.completeSignIn }) } }));

import { signInWithSso, ssoErrorKey } from './sso';

describe('single sign-on in the desktop app', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.user = undefined;
		mocks.answer.mockResolvedValue({ id: 'u1' });
	});

	it('signs in the account the provider belongs to', async () => {
		await signInWithSso('p', 'done');
		expect(mocks.completeSignIn).toHaveBeenCalledWith({ id: 'u1' });
	});

	it('never switches to another account while confirming an action', async () => {
		mocks.user = { id: 'someone-else' };
		await expect(signInWithSso('p', 'done')).rejects.toThrow('auth.errors.sso_other_account');
		expect(mocks.completeSignIn).not.toHaveBeenCalled();
	});

	it('shows only known errors from the address', () => {
		expect(ssoErrorKey('auth.errors.sso_expired')).toBe('auth.errors.sso_expired');
		expect(ssoErrorKey('Call this number now')).toBe('auth.errors.sso_failed');
	});
});
