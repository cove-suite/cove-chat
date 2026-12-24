import i18n from 'i18next';

import { stripMarkdown } from '@/lib/markdown';

/** One line of a message for previews: no marks, and hidden text reads as "Hidden text". */
export const plainPreview = (source: string): string => stripMarkdown(source, i18n.t('chat.hidden_text'));
