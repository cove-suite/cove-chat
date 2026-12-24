import { apiClient, request } from '@/api/client';
import type { Message } from '@/types/api';
import type { Reminder, ReminderTarget } from '../utils/reminder';

const URL = '/api/me/reminders';

export async function apiListReminders(): Promise<Reminder[]> {
	const res = await request<{ items?: Reminder[] } | Reminder[]>(apiClient.get(URL));
	return (Array.isArray(res) ? res : res.items) ?? [];
}

/** Sets a reminder; one that is already waiting for the message moves to the new time. */
export const apiSetReminder = (target: ReminderTarget, at: Date) =>
	request<Reminder>(apiClient.post(URL, { channel_id: target.channel_id, message_id: target.message_id, remind_at: at.toISOString() }));

export const apiMoveReminder = (id: string, at: Date) => request<Reminder>(apiClient.patch(`${URL}/${id}`, { remind_at: at.toISOString() }));

export const apiDeleteReminder = (id: string) => request<unknown>(apiClient.delete(`${URL}/${id}`));

/** One message, in the shape of a history item. 404 for anything the chat's list would not show. */
export const apiGetMessage = (channelId: string, messageId: string) =>
	request<Message>(apiClient.get(`/api/channels/${channelId}/messages/${messageId}`));
