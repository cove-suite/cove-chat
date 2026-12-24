/** One waiting reminder as the server lists it (`GET /api/me/reminders`). The message text is never part of it. */
export interface Reminder {
	id: string;
	channel_id: string;
	message_id: string;
	remind_at: string;
	created_at?: string;
}

/** What a reminder points at: also the decrypted body of a `reminder` message. */
export interface ReminderTarget {
	channel_id: string;
	message_id: string;
}

export function parseReminderBody(text: string | undefined): ReminderTarget | null {
	try {
		const v = JSON.parse(text ?? '') as Partial<ReminderTarget> | null;
		if (typeof v?.channel_id !== 'string' || typeof v.message_id !== 'string' || !v.channel_id || !v.message_id) return null;
		return { channel_id: v.channel_id, message_id: v.message_id };
	} catch {
		return null;
	}
}

export const sortReminders = (list: Reminder[]): Reminder[] => [...list].sort((a, b) => Date.parse(a.remind_at) - Date.parse(b.remind_at));

/** Puts `item` in; a message has one waiting reminder, so an earlier one for it goes. */
export const putReminder = (list: Reminder[], item: Reminder): Reminder[] =>
	sortReminders([...list.filter((r) => r.id !== item.id && r.message_id !== item.message_id), item]);

/** The translation key for a refused request, from the `code` of the error body. */
export function reminderErrorKey(data: unknown): string {
	const code = (data as { code?: unknown } | null | undefined)?.code;
	if (code === 'reminder_limit_reached') return 'reminders.limit';
	if (code === 'reminder_time_invalid') return 'reminders.too_soon';
	return 'reminders.failed';
}
