import i18n from '@/i18n';

import en from './en.json';

/** The words of grouped files, outside the main translation files so the entry chunk stays small. */
const lazyStrings: Record<string, () => Promise<{ default: Record<string, unknown> }>> = {
	fa: () => import('./fa.json'),
	ar: () => import('./ar.json'),
	ru: () => import('./ru.json'),
	tr: () => import('./tr.json'),
};

i18n.addResourceBundle('en', 'translation', en, true, true);

/** Adds the strings of [lng] to the store; true when something new was added. */
export async function loadAlbumStrings(lng: string): Promise<boolean> {
	const base = lng.split('-')[0];
	const load = lazyStrings[base];
	if (!load || i18n.getResource(base, 'translation', 'albums.send')) return false;
	const mod = await load();
	i18n.addResourceBundle(base, 'translation', mod.default, true, true);
	return true;
}

i18n.on('languageChanged', (lng) => {
	void loadAlbumStrings(lng).then((added) => {
		if (added) void i18n.changeLanguage(lng);
	});
});

export const stringsReady = (): Promise<unknown> => loadAlbumStrings(i18n.language);
