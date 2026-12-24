import i18n from '@/i18n';
import { toast } from 'sonner';

import { APIError } from '@/api/client';
import { validateSendAt } from '@/domains/scheduled/utils/scheduled';
import { apiDeleteReminder, apiMoveReminder, apiSetReminder } from '../api/reminders';
import { useRemindersStore } from '../store/reminders.store';
import { reminderErrorKey, type ReminderTarget } from '../utils/reminder';
import { whenText } from '../utils/times';

const fail = (err: unknown) => toast.error(i18n.t(reminderErrorKey(err instanceof APIError ? err.data : null)));

/** Sets a reminder, or moves the waiting one with `id`. A time outside the allowed window is not sent. */
export async function saveReminder(target: ReminderTarget & { id?: string }, at: Date): Promise<boolean> {
	const problem = validateSendAt(at, new Date());
	if (problem) {
		toast.error(i18n.t(`reminders.${problem}`));
		return false;
	}
	try {
		const item = target.id ? await apiMoveReminder(target.id, at) : await apiSetReminder(target, at);
		useRemindersStore.getState().put(item);
		toast.success(i18n.t('reminders.set_for', { time: whenText(at, new Date(), i18n.t, i18n.language) }));
		return true;
	} catch (err) {
		fail(err);
		return false;
	}
}

export async function removeReminder(id: string) {
	try {
		await apiDeleteReminder(id);
		useRemindersStore.getState().remove(id);
		toast.success(i18n.t('reminders.removed'));
	} catch (err) {
		// Already gone (sent, or removed on another device): the list follows.
		if (err instanceof APIError && err.status === 404) useRemindersStore.getState().remove(id);
		else fail(err);
	}
}
