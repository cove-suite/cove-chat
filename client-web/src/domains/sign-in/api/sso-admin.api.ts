import { apiClient, request } from '@/api/client';

export interface AdminProvider {
	id: string;
	name: string;
	issuer: string;
	client_id: string;
	has_secret: boolean;
	create_accounts: boolean;
	enabled: boolean;
	tested?: boolean;
	/** Linked accounts. */
	people: number;
}

export interface AdminSsoInfo {
	redirect_uri: string;
	/** False while the server has no address a provider can send people back to. */
	available: boolean;
	/** Why passwords cannot be turned off yet; absent when they can. */
	password_off_error?: string;
	providers: AdminProvider[];
}

export interface ProviderFields {
	name: string;
	issuer: string;
	client_id: string;
	/** Left out to keep the saved one: it is never sent back. */
	client_secret?: string;
	create_accounts: boolean;
}

export const adminSsoKey = ['admin', 'sso'] as const;

/** `password` in each call is the admin's own, empty for an account without one. */
export const apiAdminSso = () => request<AdminSsoInfo>(apiClient.get('/api/admin/sso'));

export const apiAddProvider = (fields: ProviderFields, password: string) =>
	request<AdminProvider>(apiClient.post('/api/admin/sso', { ...fields, enabled: true, password }));

export const apiEditProvider = (id: string, fields: ProviderFields, password: string) =>
	request<AdminProvider>(apiClient.patch(`/api/admin/sso/${encodeURIComponent(id)}`, { ...fields, password }));

export const apiRemoveProvider = (id: string, password: string) =>
	request<void>(apiClient.post(`/api/admin/sso/${encodeURIComponent(id)}/remove`, { password }));

export const apiTestProvider = (fields: { id?: string; issuer: string; client_id: string; client_secret?: string }, password: string) =>
	request<{ url: string }>(apiClient.post('/api/admin/sso/test', { ...fields, password }));
