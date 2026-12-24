import type { Message } from '@/types/api';

/** The plaintext fields that tie files sent together into one message. */
export interface GroupFields {
	group_id: string;
	group_pos: number;
	group_size: number;
}

/** The decrypted body of a `file` message, as far as this module reads it. */
export interface FileBody {
	file_id: string;
	name?: string;
	mime: string;
	size: number;
	nonce: string;
	duration?: number;
	width?: number;
	height?: number;
	caption?: string;
	title?: string;
	artist?: string;
	as_document?: boolean;
	gif?: boolean;
	thumb_ciphertext?: string;
	thumb_nonce?: string;
}

export const isGrouped = (m: Pick<Message, 'type' | 'group_id' | 'group_size'>): boolean =>
	m.type === 'file' && !!m.group_id && (m.group_size ?? 0) >= 2;

export const groupKey = (m: Pick<Message, 'sender_id' | 'group_id'>): string => `grp-${m.sender_id}-${m.group_id}`;

const bodies = new Map<string, FileBody | null>();

/** Parses a file body once per text; null for anything that is not one. */
export function fileBody(text: string | undefined): FileBody | null {
	if (!text?.startsWith('{')) return null;
	let body = bodies.get(text);
	if (body === undefined) {
		try {
			const parsed = JSON.parse(text) as Partial<FileBody>;
			body = typeof parsed.file_id === 'string' && typeof parsed.mime === 'string' ? (parsed as FileBody) : null;
		} catch {
			body = null;
		}
		if (bodies.size > 2000) bodies.clear();
		bodies.set(text, body);
	}
	return body;
}

/** A picture or video that can be a tile of the grid. */
export const isMediaType = (mime: string): boolean =>
	(mime.startsWith('image/') && !mime.includes('heic')) || mime.startsWith('video/');

export const isMediaBody = (b: FileBody): boolean => !b.as_document && isMediaType(b.mime);

/** The loaded parts of the message's group in sending order (the first one is the anchor). */
export function partsOf<T extends Message>(messages: T[], msg: T): T[] {
	if (!isGrouped(msg)) return [msg];
	const key = groupKey(msg);
	return messages.filter((m) => isGrouped(m) && groupKey(m) === key).sort((a, b) => (a.group_pos ?? 0) - (b.group_pos ?? 0));
}
