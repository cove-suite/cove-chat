import i18n from '@/i18n';

import en from './en.json';

/**
 * The words of the Plugins page, the server's themes and the "belongs to a plugin" message live outside the main
 * translation files so the entry chunk stays small. Importing this module adds them for the current language and keeps
 * them in step when the language changes.
 */
const lazyStrings: Record<string, () => Promise<{ default: Record<string, unknown> }>> = {
	fa: () => import('./fa.json'),
	ar: () => import('./ar.json'),
	ru: () => import('./ru.json'),
	tr: () => import('./tr.json'),
};

i18n.addResourceBundle('en', 'translation', en, true, true);

/** Adds the strings of [lng] to the store; true when something new was added. */
export async function loadPluginStrings(lng: string): Promise<boolean> {
	const base = lng.split('-')[0];
	const load = lazyStrings[base];
	if (!load || i18n.getResource(base, 'translation', 'plugins.title')) return false;
	const mod = await load();
	i18n.addResourceBundle(base, 'translation', mod.default, true, true);
	return true;
}

/** Loads the words of the current language and redraws with them. */
export async function pluginStringsReady(lng: string = i18n.language): Promise<void> {
	if (await loadPluginStrings(lng).catch(() => false)) await i18n.changeLanguage(lng);
}

i18n.on('languageChanged', (lng) => void pluginStringsReady(lng));
void pluginStringsReady();
