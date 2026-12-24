import { isMediaType } from './group';
import type { Picked } from '../store/outbox.store';

export const MAX_PER_MESSAGE = 10;

export const isMediaFile = (p: Pick<Picked, 'file' | 'asDocument'>): boolean => !p.asDocument && isMediaType(p.file.type);

export interface Planned {
	/** Sent with group fields. */
	group: boolean;
	items: Picked[];
}

/**
 * How picked files become messages. Sent as one message: pictures and videos first, then everything else, ten to a
 * message at most. Otherwise every file is its own message, in the order shown.
 */
export function planSend(picked: Picked[], asOne: boolean): Planned[] {
	if (!asOne) return picked.map((p) => ({ group: false, items: [p] }));
	const plan: Planned[] = [];
	for (const list of [picked.filter(isMediaFile), picked.filter((p) => !isMediaFile(p))]) {
		for (let i = 0; i < list.length; i += MAX_PER_MESSAGE) {
			const items = list.slice(i, i + MAX_PER_MESSAGE);
			plan.push({ group: items.length > 1, items });
		}
	}
	return plan;
}
