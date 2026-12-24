import { apiClient, request } from '@/api/client';

/** The caller's email alerts. `address` is empty when none was added. */
export interface MyEmail {
	address: string;
	confirmed: boolean;
	enabled: boolean;
	wait_minutes: number;
	only_direct: boolean;
	/** The mail server refused the address. */
	problem?: 'refused';
}

export const myEmailKey = ['me', 'email'] as const;

export const apiGetMyEmail = () => request<MyEmail>(apiClient.get('/api/me/email'));

/** `password` is empty for an account without one, which confirms itself first. */
export const apiSetMyEmail = (address: string, password: string, language: string) =>
	request<MyEmail>(apiClient.post('/api/me/email', { address, password, language }));

export const apiConfirmMyEmail = (code: string) => request<MyEmail>(apiClient.post('/api/me/email/confirm', { code }));

export const apiUpdateMyEmail = (changes: Partial<Pick<MyEmail, 'enabled' | 'wait_minutes' | 'only_direct'>>) =>
	request<MyEmail>(apiClient.patch('/api/me/email', changes));

export const apiDeleteMyEmail = () => request<void>(apiClient.delete('/api/me/email'));

export interface MailServerFields {
	enabled: boolean;
	host: string;
	port: number;
	security: string;
	username: string;
	from: string;
	server_url: string;
}

export interface MailServer extends MailServerFields {
	has_password: boolean;
	/** When a test went out with exactly the saved settings. */
	tested_at?: string;
}

/** `smtp_password` left out keeps the saved one; `password` is the admin's own. */
export type MailServerRequest = MailServerFields & { smtp_password?: string; password: string };

export const mailServerKey = ['admin', 'email'] as const;

export const apiGetMailServer = () => request<MailServer>(apiClient.get('/api/admin/email'));

export const apiSaveMailServer = (body: MailServerRequest) => request<MailServer>(apiClient.put('/api/admin/email', body));

export const apiTestMailServer = (body: MailServerRequest & { to: string }) =>
	request<{ sent_at: string }>(apiClient.post('/api/admin/email/test', body));
