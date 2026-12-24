import type { TFunction } from 'i18next';

import { packageErrorMessage } from '@/domains/admin/utils/bot-packages';

export const PLUGIN_EXTENSION = '.coveplugin';

/** "a, b and c" in the language in use. */
export const joinList = (words: string[], language: string): string => new Intl.ListFormat(language, { type: 'conjunction' }).format(words);

export const capitalise = (text: string, language: string): string => text.charAt(0).toLocaleUpperCase(language) + text.slice(1);

/** Display text for a failed plugin request. */
export function pluginErrorMessage(t: TFunction, err: unknown): string {
	const message = err instanceof Error ? err.message : '';
	const name = (err as { data?: { details?: { name?: string } } } | null)?.data?.details?.name;
	if (message === 'plugins.errors.conflict') return t(message, { name: name ?? '' });
	if (message === 'plugins.errors.server_too_old') return t(message);
	return packageErrorMessage(t, err);
}
