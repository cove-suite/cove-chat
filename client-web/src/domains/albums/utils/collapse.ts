import type { Message } from '@/types/api';

import type { OutBatch } from '../store/outbox.store';
import { fileBody, groupKey, isGrouped } from './group';

type Listed = Message & { text?: string };

/** One row of the chat: a message, or the files sent as one. */
export interface Entry {
	/** The anchor: the lowest of the group's files that is here, at the time of the first one. */
	msg: Listed;
	/** The row's key; it stays the same while files of a group arrive or are removed. */
	id: string;
	/** The loaded files of the group in sending order, when there are two or more. */
	parts?: Listed[];
	/** The files of this row that are still on their way. */
	batchId?: string;
}

/** Rows that did not change keep their objects, so that the memoised message row is not drawn again. */
const memo = new WeakMap<Listed, { parts: Listed[]; sentAt: string; msg: Listed }>();

function gathered(found: Listed[]): { msg: Listed; parts: Listed[] } {
	const parts = [...found].sort((a, b) => (a.group_pos ?? 0) - (b.group_pos ?? 0) || (a.id < b.id ? -1 : 1));
	const anchor = parts[0];
	const sentAt = found.reduce((min, m) => (m.sent_at < min ? m.sent_at : min), anchor.sent_at);
	const known = memo.get(anchor);
	if (known && known.sentAt === sentAt && known.parts.length === parts.length && known.parts.every((p, i) => p === parts[i])) return known;
	const made = { parts, sentAt, msg: sentAt === anchor.sent_at ? anchor : { ...anchor, sent_at: sentAt } };
	memo.set(anchor, made);
	return made;
}

/**
 * Turns a newest-first message list into rows: files with one (sender, group_id) become one row where the oldest of
 * them stands, and files still on their way are added to their row, or as new rows at the bottom.
 */
export function collapse(messages: Listed[], batches: OutBatch[] = [], userId = ''): Entry[] {
	if (!batches.length && !messages.some((m) => m.group_id)) return messages.map((msg) => ({ msg, id: msg.id }));

	const groups = new Map<string, Listed[]>();
	for (const m of messages) {
		if (!isGrouped(m)) continue;
		const key = groupKey(m);
		const list = groups.get(key);
		if (list) list.push(m);
		else groups.set(key, [m]);
	}

	const waiting = new Map<string, OutBatch>();
	const alone: OutBatch[] = [];
	if (batches.length) {
		const listed = new Set<string>();
		for (const m of messages) {
			if (m.type !== 'file' || m.sender_id !== userId) continue;
			const id = fileBody(m.text)?.file_id;
			if (id) listed.add(id);
		}
		for (const batch of batches) {
			const items = batch.items.filter((i) => !i.fileId || !listed.has(i.fileId));
			const key = batch.groupId ? groupKey({ sender_id: userId, group_id: batch.groupId }) : '';
			if (key && groups.has(key)) waiting.set(key, batch);
			else if (items.length) alone.push(batch);
		}
	}

	const entries: Entry[] = alone.reverse().map((batch) => ({
		id: batch.groupId ? groupKey({ sender_id: userId, group_id: batch.groupId }) : `out-${batch.id}`,
		batchId: batch.id,
		msg: {
			id: `out-${batch.id}`,
			channel_id: batch.channelId,
			sender_id: userId,
			type: 'file',
			ciphertext: '',
			nonce: '',
			sent_at: batch.createdAt,
			group_id: batch.groupId,
			group_size: batch.groupId ? batch.items.length : undefined,
		} as Listed,
	}));

	const placed = new Set<string>();
	// From the oldest end, so that a group stands where its first file does.
	const rows: Entry[] = [];
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i];
		if (!isGrouped(m)) {
			rows.push({ msg: m, id: m.id });
			continue;
		}
		const key = groupKey(m);
		if (placed.has(key)) continue;
		placed.add(key);
		const { msg, parts } = gathered(groups.get(key)!);
		rows.push({ msg, id: key, parts: parts.length > 1 ? parts : undefined, batchId: waiting.get(key)?.id });
	}
	rows.reverse();
	return entries.length ? entries.concat(rows) : rows;
}
