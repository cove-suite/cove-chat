import { baseLang, modelLanguages, type Model } from './manifest';

export const languageName = (ui: string, code: string): string => {
	const base = baseLang(code);
	try {
		return new Intl.DisplayNames([ui], { type: 'language' }).of(base) ?? base;
	} catch {
		return base;
	}
};

/** "Persian and English". */
export const modelName = (ui: string, model: Model): string =>
	new Intl.ListFormat(ui, { type: 'conjunction' }).format(modelLanguages(model).map((l) => languageName(ui, l)));

export const megabytes = (ui: string, bytes: number): string => new Intl.NumberFormat(ui, { maximumFractionDigits: 0 }).format(bytes / 1e6);
