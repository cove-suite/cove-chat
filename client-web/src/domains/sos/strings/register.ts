import i18n from '@/i18n';

import en from './en.json';

/**
 * The words of the Safety tab, the send flow, the active bar and the SOS cards live outside the app's main translation
 * files so the entry chunk stays small: only the short labels the chat list, the profile menu and the error toasts
 * need are in `locales/*.json`. This module belongs to the lazy SOS chunks; importing it adds the strings of the
 * current language (English right away, the others after a small fetch) and keeps them in step when the language
 * changes.
 */
const lazyStrings: Record<string, () => Promise<{ default: Record<string, unknown> }>> = {
	fa: () => import('./fa.json'),
	ar: () => import('./ar.json'),
	ru: () => import('./ru.json'),
	tr: () => import('./tr.json'),
};

i18n.addResourceBundle('en', 'translation', en, true, true);

/** Adds the SOS strings of [lng] to the store; true when something new was added. */
export async function loadSosStrings(lng: string): Promise<boolean> {
	const base = lng.split('-')[0];
	const load = lazyStrings[base];
	if (!load || i18n.getResource(base, 'translation', 'sos.and')) return false;
	const mod = await load();
	i18n.addResourceBundle(base, 'translation', mod.default, true, true);
	return true;
}

// A language switched while an SOS view is open: load its strings, then tell the views to redraw.
i18n.on('languageChanged', (lng) => {
	void loadSosStrings(lng).then((added) => {
		if (added) void i18n.changeLanguage(lng);
	});
});

/** Resolves once the strings of the language in use are in the store; lazy views wait for it before they draw. */
export const sosStringsReady = (): Promise<unknown> => loadSosStrings(i18n.language);
