import { createElement, lazy, Suspense } from 'react';

import type { Channel, Message } from '@/types/api';

export type RemindersProps =
	/** The "Remind me" entry of a message menu; nothing on a server without reminders. */
	| { part: 'menu'; channelId: string; messageId: string }
	/** The body of a `reminder` message. */
	| { part: 'card'; msg: Message & { text?: string }; channel: Channel }
	/** The list at the top of Saved Messages and the "Pick a time" dialog. Mount only when the server has reminders. */
	| { part: 'host'; channel: Channel };

const Views = lazy(() => import('./load').then((m) => m.load()));

/** Every reminder view, loaded on first use together with its words. One component keeps the first bundle small. */
export const Reminders = (props: RemindersProps) => createElement(Suspense, { fallback: null }, createElement(Views, props));
