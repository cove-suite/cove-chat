import i18n from '@/i18n';

import en from './en.json';

/**
 * The words of the contact picker, card bubble, consent sheet and the settings section live outside the app's main
 * translation files so the entry chunk stays small: only the short labels the composer and chat list need are in
 * `locales/*.json`. This module belongs to the lazy contact chunks; importing it adds the strings of the current
 * language (English right away, the others after a small fetch) and keeps them in step when the language changes.
 */
const lazyStrings: Record<string, () => Promise<{ default: Record<string, unknown> }>> = {
	fa: () => import('./fa.json'),
	ar: () => import('./ar.json'),
	ru: () => import('./ru.json'),
	tr: () => import('./tr.json'),
};

i18n.addResourceBundle('en', 'translation', en, true, true);

/** Adds the contact strings of [lng] to the store; true when something new was added. */
export async function loadContactStrings(lng: string): Promise<boolean> {
	const base = lng.split('-')[0];
	const load = lazyStrings[base];
	if (!load || i18n.getResource(base, 'translation', 'contacts.picker_title')) return false;
	const mod = await load();
	i18n.addResourceBundle(base, 'translation', mod.default, true, true);
	return true;
}

// A language switched while a contact view is open: load its strings, then tell the views to redraw.
i18n.on('languageChanged', (lng) => {
	void loadContactStrings(lng).then((added) => {
		if (added) void i18n.changeLanguage(lng);
	});
});

/** Resolves once the strings of the language in use are in the store; lazy views wait for it before they draw. */
export const contactStringsReady = (): Promise<unknown> => loadContactStrings(i18n.language);
