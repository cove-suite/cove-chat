import { apiClient, request } from '@/api/client';
import type { SafetyContact, SafetySettings, SosAlertState } from '../utils/sos-core';

export const safetyKeys = {
	contacts: ['safety', 'contacts'] as const,
	requests: ['safety', 'requests'] as const,
	settings: ['safety', 'settings'] as const,
	active: ['safety', 'active'] as const,
};

interface Items {
	items: SafetyContact[];
}

export const apiGetContacts = () => request<Items>(apiClient.get('/api/safety/contacts')).then((r) => r.items ?? []);
/** Asks someone to be an emergency contact. Rejects with 409 `sos_contact_limit` over 5, 400 `validation_failed` for someone who cannot be, 403 when they blocked me. */
export const apiAddContact = (userId: string) => request<SafetyContact>(apiClient.put(`/api/safety/contacts/${userId}`));
export const apiRemoveContact = (userId: string) => request<void>(apiClient.delete(`/api/safety/contacts/${userId}`));

/** People who asked me to be their emergency contact (`user_id` is who asked). */
export const apiGetRequests = () => request<Items>(apiClient.get('/api/safety/requests')).then((r) => r.items ?? []);
export const apiAcceptRequest = (userId: string) => request<SafetyContact>(apiClient.post(`/api/safety/requests/${userId}/accept`));
export const apiDeclineRequest = (userId: string) => request<void>(apiClient.post(`/api/safety/requests/${userId}/decline`));
/** Stops me being someone's emergency contact. */
export const apiStopBeingContact = (userId: string) => request<void>(apiClient.delete(`/api/safety/requests/${userId}`));

export const apiGetSettings = () => request<SafetySettings>(apiClient.get('/api/safety/settings'));
export const apiPutSettings = (s: SafetySettings) => request<SafetySettings>(apiClient.put('/api/safety/settings', s));

interface Started {
	sos_state: SosAlertState | null;
}

export const apiStartSos = (note?: string) => request<Started>(apiClient.post('/api/safety/sos', note ? { note } : {}));
export const apiGetActiveSos = () => request<Started>(apiClient.get('/api/safety/sos/active')).then((r) => r.sos_state ?? null);
export const apiSosPosition = (id: string, lat: number, lng: number, acc?: number) =>
	request<{ sos_state: SosAlertState; accepted: boolean }>(apiClient.post(`/api/safety/sos/${id}/position`, { lat, lng, ...(acc ? { acc: Math.round(acc) } : {}) }));
const act = (id: string, what: 'extend' | 'safe' | 'cancel' | 'on-my-way') =>
	request<Started>(apiClient.post(`/api/safety/sos/${id}/${what}`)).then((r) => r.sos_state as SosAlertState);
export const apiExtendSos = (id: string) => act(id, 'extend');
export const apiSosSafe = (id: string) => act(id, 'safe');
export const apiSosCancel = (id: string) => act(id, 'cancel');
export const apiOnMyWay = (id: string) => act(id, 'on-my-way');
