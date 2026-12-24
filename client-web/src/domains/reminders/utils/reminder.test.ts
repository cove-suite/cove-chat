import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { selectionActions } from '@/domains/messages/utils/message-selection';
import { parseReminderBody, putReminder, reminderErrorKey, type Reminder } from './reminder';
import { reminderChoices } from './times';

/** A local date-time: the choices are computed in the device's time zone. */
const local = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi);
const at = (now: Date, id: string) => reminderChoices(now).find((c) => c.id === id)?.at;

describe('reminder times', () => {
	// A zone with clock changes, so the tests mean the same everywhere.
	beforeAll(() => {
		vi.stubEnv('TZ', 'Europe/Berlin');
	});
	afterAll(() => {
		vi.unstubAllEnvs();
	});

	it('offers four times', () => {
		const now = local(2030, 5, 8, 14, 22);
		expect(reminderChoices(now).map((c) => c.id)).toEqual(['hour', 'evening', 'tomorrow', 'monday']);
		expect(at(now, 'hour')).toEqual(local(2030, 5, 8, 15, 22));
		expect(at(now, 'evening')).toEqual(local(2030, 5, 8, 18));
		expect(at(now, 'tomorrow')).toEqual(local(2030, 5, 9, 9));
		expect(at(now, 'monday')).toEqual(local(2030, 5, 13, 9));
	});

	it('hides "This evening" from 17:00', () => {
		expect(at(local(2030, 5, 8, 16, 59), 'evening')).toBeDefined();
		expect(at(local(2030, 5, 8, 17, 0), 'evening')).toBeUndefined();
		expect(at(local(2030, 5, 8, 23, 0), 'evening')).toBeUndefined();
	});

	it('takes "Next Monday" on a Monday to the week after, and on a Sunday to the next day', () => {
		expect(at(local(2030, 5, 13, 8), 'monday')).toEqual(local(2030, 5, 20, 9));
		expect(at(local(2030, 5, 12, 20), 'monday')).toEqual(local(2030, 5, 13, 9));
	});

	it('keeps 09:00 across both clock changes', () => {
		// Berlin moves on 31 March 2030 and back on 27 October 2030.
		expect(local(2030, 3, 30, 12).getTimezoneOffset()).not.toBe(local(2030, 4, 1, 12).getTimezoneOffset());
		for (const now of [local(2030, 3, 30, 12), local(2030, 10, 26, 12)]) {
			expect(at(now, 'tomorrow')?.getHours()).toBe(9);
			expect(at(now, 'monday')?.getHours()).toBe(9);
			expect(at(now, 'monday')?.getDay()).toBe(1);
		}
		expect(at(local(2030, 3, 25, 9), 'monday')).toEqual(local(2030, 4, 1, 9));
	});
});

const item = (id: string, message: string, remindAt: string): Reminder => ({ id, channel_id: 'c1', message_id: message, remind_at: remindAt });

describe('reminder list and bodies', () => {
	it('keeps one reminder per message, soonest first', () => {
		const list = [item('a', 'm1', '2030-01-02T00:00:00Z'), item('b', 'm2', '2030-01-03T00:00:00Z')];
		expect(putReminder(list, item('c', 'm2', '2030-01-01T00:00:00Z')).map((r) => r.id)).toEqual(['c', 'a']);
	});

	it('reads the body of a reminder message and nothing else', () => {
		expect(parseReminderBody('{"channel_id":"c1","message_id":"m1"}')).toEqual({ channel_id: 'c1', message_id: 'm1' });
		for (const bad of [undefined, '', 'x', 'null', '{}', '{"channel_id":"c1"}', '[decryption failed]']) expect(parseReminderBody(bad)).toBeNull();
	});

	it('names the refusals', () => {
		expect(reminderErrorKey({ code: 'reminder_limit_reached' })).toBe('reminders.limit');
		expect(reminderErrorKey({ code: 'reminder_time_invalid' })).toBe('reminders.too_soon');
		expect(reminderErrorKey(null)).toBe('reminders.failed');
	});

	it('cannot be replied to or forwarded from a selection', () => {
		const actions = selectionActions([{ sender_id: 'me', type: 'reminder' }], 'me', false);
		expect(actions).toMatchObject({ canReply: false, canForward: false, canCopy: false });
	});
});
