const DOCS_ORIGIN = 'https://covechat.dev';
/** Languages the website has besides English, which sits at the root. */
const DOCS_LANGUAGES = ['fa', 'ar', 'ru', 'tr'];

/** The full formatting guide on the website, in the given language when the site has it. */
export function formattingGuideUrl(language: string): string {
	const base = language.split('-')[0];
	const prefix = DOCS_LANGUAGES.includes(base) ? `/${base}` : '';
	return `${DOCS_ORIGIN}${prefix}/docs/clients/message-formatting/`;
}
