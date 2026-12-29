import { apiClient, request } from '@/api/client';
import type { BotScope } from '@/domains/bots/types/bots.types';
import type { ConnectRequest } from '../utils/connect-request';

/** What the connect page shows (`POST /api/admin/app-connect/check`). */
export interface ConnectCheck {
	name: string;
	username: string;
	username_taken: boolean;
	host: string;
	scopes: BotScope[];
	reconnect: boolean;
	/** The bot the app has already; only when reconnecting. */
	bot?: { id: string; username: string };
	/** What was approved last time; only when reconnecting. */
	previous_scopes?: BotScope[];
}

export const apiCheckAppConnect = (body: ConnectRequest) => request<ConnectCheck>(apiClient.post('/api/admin/app-connect/check', body));

export const apiApproveAppConnect = (body: ConnectRequest) => request<{ redirect_to: string }>(apiClient.post('/api/admin/app-connect/approve', body));
