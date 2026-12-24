import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { parseIsoDate } from '@/lib/calendar';

/**
 * The dates of the in-chat search, in the app language (on the Gregorian calendar, like the date picker):
 * `row` for a result ("Today, 6:12 PM", "Yesterday", "Dec 18", with the year when it is not this one) and
 * `range` for the date filter's label (null when no date is set).
 */
export function useChatSearchDates() {
	const { t, i18n } = useTranslation();
	return useMemo(() => {
		const locale = `${(i18n.language || 'en').split('-u-')[0]}-u-ca-gregory`;
		const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });
		const thisYear = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' });
		const otherYear = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric' });
		const day = (d: Date) => (d.getFullYear() === new Date().getFullYear() ? thisYear : otherYear).format(d);
		return {
			row(sentAt: string): string {
				const d = new Date(sentAt);
				if (Number.isNaN(d.getTime())) return '';
				const now = new Date();
				if (d.toDateString() === now.toDateString()) return t('chat_search.today_at', { time: time.format(d) });
				if (d.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString()) return t('chat.yesterday');
				return day(d);
			},
			range(from: string, to: string): string | null {
				const start = parseIsoDate(from);
				const end = parseIsoDate(to);
				if (start && end) return from === to ? day(start) : t('chat_search.date_range', { from: day(start), to: day(end) });
				if (start) return t('chat_search.date_from', { date: day(start) });
				if (end) return t('chat_search.date_until', { date: day(end) });
				return null;
			},
		};
	}, [t, i18n.language]);
}
