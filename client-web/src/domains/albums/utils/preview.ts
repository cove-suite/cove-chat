import { db } from '@/lib/db';
import { plainPreview } from '@/utils/plain-preview';
import type { Message } from '@/types/api';

import { fileBody, groupKey, isGrouped } from './group';
import { countLabel, kindOfBody, withCaption, type Kind } from './label';

/** What is known of the groups whose parts arrived one by one. */
const seen = new Map<string, { kinds: Set<Kind>; caption: string; positions: Set<number> }>();

export const forgetPreviews = () => seen.clear();

function add(msg: Message, text: string | undefined) {
	const key = `${msg.channel_id}-${groupKey(msg)}`;
	let group = seen.get(key);
	if (!group) seen.set(key, (group = { kinds: new Set(), caption: '', positions: new Set() }));
	const body = fileBody(text);
	group.kinds.add(kindOfBody(body));
	group.positions.add(msg.group_pos ?? 0);
	if (body?.caption) group.caption = body.caption;
	return group;
}

/**
 * The words for a `file` message in the chat list and in a notification, or null when the usual ones will do. Without
 * the message itself (the chat list after a reload) its group is looked up in the messages kept on this device.
 */
export async function albumPreview(text: string, part?: Message, fromStore = false): Promise<string | null> {
	if (!part || !isGrouped(part)) {
		const caption = fileBody(text)?.caption;
		return caption ? plainPreview(caption) : null;
	}
	if (fromStore) {
		const cached = await db.getCachedMessages(part.channel_id, 50).catch(() => []);
		for (const m of cached) if (isGrouped(m) && groupKey(m) === groupKey(part)) add(m, m.text);
	}
	const group = add(part, text);
	const what = countLabel(group.kinds, Math.max(part.group_size ?? 0, group.positions.size));
	return withCaption(what, plainPreview(group.caption));
}
