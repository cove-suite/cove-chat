import { apiClient, desktopDeviceHeaders, request } from '@/api/client';
import type { AuthUser } from '@/types/api';
import { isWails } from '@/utils/wails';
import type { CreationOptionsJSON, CredentialJSON, RequestOptionsJSON } from '../utils/webauthn';

export interface SecurityInfo {
	two_factor: { enabled: boolean; enabled_at?: string; recovery_left: number };
	password_changed_at?: string;
	/** Absent on servers without passkeys and sign-in rules. */
	passkeys?: Passkey[];
	protection?: { required: boolean; due_at?: string };
	/** False for accounts made by single sign-on; absent on servers without it. */
	has_password?: boolean;
	/** This session proved who it is a few minutes ago (accounts without a password). */
	confirmed?: boolean;
	sso?: (SsoProvider & { connected: boolean })[];
}

export interface SsoProvider {
	id: string;
	name: string;
}

export interface Passkey {
	id: string;
	name: string;
	created_at: string;
	last_used_at?: string;
}

export const securityKey = ['security'] as const;

export const apiGetSecurity = () => request<SecurityInfo>(apiClient.get('/api/me/security'));

export const apiTwoFactorSetup = (password: string) =>
	request<{ secret: string; uri: string }>(apiClient.post('/api/me/two-factor/setup', { password }));

export const apiTwoFactorEnable = (code: string) =>
	request<{ recovery_codes: string[] }>(apiClient.post('/api/me/two-factor/enable', { code }));

export const apiTwoFactorDisable = (password: string) =>
	request<void>(apiClient.post('/api/me/two-factor/disable', { password }));

export const apiNewRecoveryCodes = (password: string) =>
	request<{ recovery_codes: string[] }>(apiClient.post('/api/me/two-factor/recovery-codes', { password }));

/** `password` is the admin's own. */
export const apiResetProtection = (userId: string, password: string) =>
	request<void>(apiClient.post(`/api/admin/users/${encodeURIComponent(userId)}/reset-protection`, { password }));

/** `challenge` limits the passkeys to the account that just gave the right password. */
export const apiPasskeyStart = (challenge?: string) =>
	request<{ options: RequestOptionsJSON; state: string }>(apiClient.post('/api/login/passkey/start', challenge ? { challenge } : {}));

/** Answers like login. */
export const apiPasskeyFinish = (state: string, credential: CredentialJSON) =>
	request<AuthUser>(apiClient.post('/api/login/passkey/finish', { state, credential }));

/** The desktop app trades the code from the browser for its own session. Answers like login. */
export async function apiAppSignIn(code: string, verifier: string) {
	const headers = isWails() ? await desktopDeviceHeaders() : undefined;
	return request<AuthUser>(apiClient.post('/api/login/app', { code, verifier }, { headers }));
}

export const apiStartPasskey = (password: string) =>
	request<{ options: CreationOptionsJSON; state: string }>(apiClient.post('/api/me/passkeys/start', { password }));

export const apiAddPasskey = (state: string, credential: CredentialJSON, name: string) =>
	request<{ id: string; name: string; created_at: string }>(apiClient.post('/api/me/passkeys', { state, credential, name }));

export const apiRemovePasskey = (id: string, password: string) =>
	request<void>(apiClient.post(`/api/me/passkeys/${encodeURIComponent(id)}/remove`, { password }));

/** Without a password, `password` is empty and a passkey or a fresh single sign-on has confirmed it is them. */
export const apiSsoLink = (id: string, password: string) =>
	request<{ url: string }>(apiClient.post(`/api/me/sso/${encodeURIComponent(id)}/link`, { password }));

export const apiSsoUnlink = (id: string, password: string) =>
	request<void>(apiClient.post(`/api/me/sso/${encodeURIComponent(id)}/unlink`, { password }));

export const apiConfirmStart = () =>
	request<{ options: RequestOptionsJSON; state: string }>(apiClient.post('/api/me/passkeys/confirm/start', {}));

export const apiConfirmFinish = (state: string, credential: CredentialJSON) =>
	request<void>(apiClient.post('/api/me/passkeys/confirm', { state, credential }));

/** Only for accounts that have none; no old password to send. */
export const apiSetPassword = (password: string) => request<unknown>(apiClient.patch('/api/users/me', { password }));
