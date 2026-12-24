import type { TFunction } from 'i18next';

import { formatMediumDateTime } from '@/lib/calendar';
import { formatClockTime } from '@/utils/datetime';

export type ChoiceId = 'hour' | 'evening' | 'tomorrow' | 'monday';

export interface Choice {
	id: ChoiceId;
	at: Date;
}

export const EVENING_HOUR = 18;
/** "This evening" is not offered from this hour on. */
export const EVENING_HIDDEN_FROM = 17;
export const MORNING_HOUR = 9;

/** `days` calendar days after `now` at `hour`:00 local time, so a clock change in between does not move the hour. */
function onDay(now: Date, days: number, hour: number): Date {
	const d = new Date(now);
	d.setDate(d.getDate() + days);
	d.setHours(hour, 0, 0, 0);
	return d;
}

export function reminderChoices(now: Date): Choice[] {
	const hour = new Date(now.getTime() + 60 * 60 * 1000);
	hour.setSeconds(0, 0);
	const out: Choice[] = [{ id: 'hour', at: hour }];
	if (now.getHours() < EVENING_HIDDEN_FROM) out.push({ id: 'evening', at: onDay(now, 0, EVENING_HOUR) });
	out.push({ id: 'tomorrow', at: onDay(now, 1, MORNING_HOUR) });
	// On a Monday this is the Monday a week later.
	out.push({ id: 'monday', at: onDay(now, (8 - now.getDay()) % 7 || 7, MORNING_HOUR) });
	return out;
}

const dayNumber = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;

/** "Today, 18:00", "Tomorrow, 09:00", "Friday, 18:00", or the date and time when it is a week or more away. */
export function whenText(at: Date, now: Date, t: TFunction, language: string): string {
	const days = dayNumber(at) - dayNumber(now);
	const time = formatClockTime(at);
	if (days === 0) return t('reminders.today_at', { time });
	if (days === 1) return t('reminders.tomorrow_at', { time });
	if (days > 1 && days < 7) {
		const weekday = new Intl.DateTimeFormat(language, { weekday: 'long' }).format(at);
		return `${weekday}${language.startsWith('fa') || language.startsWith('ar') ? '،' : ','} ${time}`;
	}
	return formatMediumDateTime(language, at);
}
