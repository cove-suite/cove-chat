import { apiClient, request } from '@/api/client';

export interface SecurityInfo {
	two_factor: { enabled: boolean; enabled_at?: string; recovery_left: number };
	password_changed_at?: string;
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
