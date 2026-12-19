import i18next from 'i18next';
import { describe, expect, it } from 'vitest';

import { timeLeftText } from '@/domains/sos/utils/sos-core';
import ar from '../strings/ar.json';
import en from '../strings/en.json';
import fa from '../strings/fa.json';
import ru from '../strings/ru.json';
import tr from '../strings/tr.json';

const langs = { ar, en, fa, ru, tr } as unknown as Record<string, { location: Record<string, string> }>;

/** The live-location line is built exactly like the SOS bar's: zero parts dropped, one digit set per language. */
function line(lang: string, minutes: number): string {
	const i = i18next.createInstance();
	void i.init({ lng: lang, resources: { [lang]: { translation: langs[lang] } }, interpolation: { escapeValue: false } });
	const parts = timeLeftText(minutes, lang);
	return i.t(`location.${parts.key}`, parts.values);
}

describe('live location time left', () => {
	it('drops zero parts in English', () => {
		expect(line('en', 60)).toBe('1 h left');
		expect(line('en', 45)).toBe('45 min left');
		expect(line('en', 65)).toBe('1 h 5 min left');
		expect(line('en', 480)).toBe('8 h left');
	});

	it('uses Persian digits only in Persian', () => {
		expect(line('fa', 65)).toBe('۱ ساعت و ۵ دقیقه مانده');
		expect(line('fa', 120)).toBe('۲ ساعت مانده');
		expect(line('ru', 65)).toBe('осталось 1 ч 5 мин');
	});

	it('has the whole-hours line in every language', () => {
		for (const l of Object.keys(langs)) expect(langs[l].location.left_hours_only, l).toContain('{{hours}}');
	});
});
