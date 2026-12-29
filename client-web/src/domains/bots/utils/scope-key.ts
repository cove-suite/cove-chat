import type { BotScope } from '../types/bots.types';

/** `messages.send` -> `messages_send`, the i18n key form (dots would nest). */
export const scopeKey = (s: BotScope) => s.replace('.', '_');
