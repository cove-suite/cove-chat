import type { Message } from '@/types/api';

import { newId } from '../store/outbox.store';
import { groupKey, isGrouped, type GroupFields } from './group';

/**
 * The group fields for copies of these messages: those that are one message stay one, under a new id in every chat.
 * Undefined for a message that goes on its own.
 */
export function regroup(messages: Message[]): (msg: Message) => ((targetId: string) => GroupFields) | undefined {
	const groups = new Map<string, Message[]>();
	for (const m of messages) {
		if (!isGrouped(m)) continue;
		const key = groupKey(m);
		const list = groups.get(key);
		if (list) list.push(m);
		else groups.set(key, [m]);
	}
	const ids = new Map<string, string>();
	return (msg) => {
		const list = isGrouped(msg) ? groups.get(groupKey(msg)) : undefined;
		if (!list || list.length < 2) return undefined;
		const at = list.indexOf(msg);
		return (targetId) => {
			const key = `${targetId} ${groupKey(msg)}`;
			let id = ids.get(key);
			if (!id) ids.set(key, (id = newId()));
			return { group_id: id, group_pos: at % 10, group_size: Math.min(10, list.length) };
		};
	};
}
