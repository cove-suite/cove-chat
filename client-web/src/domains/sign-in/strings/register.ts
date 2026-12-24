import i18n from '@/i18n';

import en from './en.json';

/**
 * The words of the Sign-in settings, the second sign-in step and the admin reset live outside the main translation
 * files so the entry chunk stays small. Importing this module adds them for the current language and keeps them in step
 * when the language changes.
 */
const lazyStrings: Record<string, () => Promise<{ default: Record<string, unknown> }>> = {
	fa: () => import('./fa.json'),
	ar: () => import('./ar.json'),
	ru: () => import('./ru.json'),
	tr: () => import('./tr.json'),
};

i18n.addResourceBundle('en', 'translation', en, true, true);

/** Adds the strings of [lng] to the store; true when something new was added. */
export async function loadSignInStrings(lng: string): Promise<boolean> {
	const base = lng.split('-')[0];
	const load = lazyStrings[base];
	if (!load || i18n.getResource(base, 'translation', 'signin.title')) return false;
	const mod = await load();
	i18n.addResourceBundle(base, 'translation', mod.default, true, true);
	return true;
}

i18n.on('languageChanged', (lng) => {
	void loadSignInStrings(lng).then((added) => {
		if (added) void i18n.changeLanguage(lng);
	});
});

export const signInStringsReady = (): Promise<unknown> => loadSignInStrings(i18n.language);
