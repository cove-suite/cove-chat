import i18n from '@/i18n';
import { plainPreview } from '@/utils/plain-preview';

import { fileBody, isMediaBody, type FileBody } from './group';

export type Kind = 'photo' | 'video' | 'file';

export function kindOfBody(body: FileBody | null): Kind {
	if (!body || !isMediaBody(body)) return 'file';
	return body.mime.startsWith('video/') ? 'video' : 'photo';
}

/** "4 photos", "3 videos", "5 photos and videos", "3 files". */
export function countLabel(kinds: Iterable<Kind>, count: number): string {
	const set = new Set(kinds);
	const key = set.has('file') || set.size === 0 ? 'files' : set.size > 1 ? 'media' : set.has('video') ? 'videos' : 'photos';
	return i18n.t(`albums.${key}`, { count });
}

/** "4 photos, Trip", with the comma of the language. */
export function withCaption(what: string, caption?: string): string {
	return caption ? `${what}${/^(fa|ar)/.test(i18n.language ?? '') ? '،' : ','} ${caption}` : what;
}

/** One line for a quoted or pinned message: what was sent and the caption. `parts` are the ones that are loaded. */
export function partsLabel(parts: { text?: string; group_size?: number }[]): string {
	const bodies = parts.map((p) => fileBody(p.text));
	const caption = plainPreview(bodies[0]?.caption ?? '').replace(/\s+/g, ' ').trim();
	// With one part loaded out of a group (a pin), the number sent is all there is to go by.
	const count = parts.length > 1 ? parts.length : (parts[0]?.group_size ?? 1);
	if (count < 2) return caption || bodies[0]?.name || countLabel(bodies.map(kindOfBody), 1);
	const what = countLabel(bodies.map(kindOfBody), count);
	return withCaption(what, caption);
}
