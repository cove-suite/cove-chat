import i18n from '@/i18n';

import en from './en.json';

/**
 * The words of app connections live outside the main translation files so the entry chunk stays small. Importing this
 * module adds them for the current language and keeps them in step when the language changes.
 */
const lazyStrings: Record<string, () => Promise<{ default: Record<string, unknown> }>> = {
	fa: () => import('./fa.json'),
	ar: () => import('./ar.json'),
	ru: () => import('./ru.json'),
	tr: () => import('./tr.json'),
};

i18n.addResourceBundle('en', 'translation', en, true, true);

/** Adds the strings of [lng] to the store; true when something new was added. */
export async function loadAppStrings(lng: string): Promise<boolean> {
	const base = lng.split('-')[0];
	const load = lazyStrings[base];
	if (!load || i18n.getResource(base, 'translation', 'appconnect.title')) return false;
	const mod = await load();
	i18n.addResourceBundle(base, 'translation', mod.default, true, true);
	return true;
}

i18n.on('languageChanged', (lng) => {
	void loadAppStrings(lng).then((added) => {
		if (added) void i18n.changeLanguage(lng);
	});
});

/** A failed load leaves English in place. */
export const appStringsReady = (): Promise<unknown> => loadAppStrings(i18n.language).catch(() => {});
