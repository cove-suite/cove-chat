import { useEffect, useState, type RefObject } from 'react';

import { loadFileBytes } from '@/domains/files/utils/file-bytes';
import { db } from '@/lib/db';
import { useAuthStore } from '@/store/store';
import type { Message } from '@/types/api';
import { ensureZstdReady } from '@/utils/file';
import { logger } from '@/utils/logger';
import { base64ToBytes, getChannelKey } from '@/ws';

import { isMediaBody, type FileBody } from './utils/group';
import { localFile } from './send';

async function thumbUrl(channelId: string, body: FileBody): Promise<string | null> {
	const key = getChannelKey(channelId);
	if (!key || !body.thumb_ciphertext || !body.thumb_nonce) return null;
	await ensureZstdReady();
	const cryptoKey = await crypto.subtle.importKey('raw', key.buffer as ArrayBuffer, { name: 'AES-GCM' }, false, ['decrypt']);
	const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: base64ToBytes(body.thumb_nonce) as BufferSource }, cryptoKey, base64ToBytes(body.thumb_ciphertext) as BufferSource);
	return URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }));
}

/** Turns true once the element has been on screen, when it is watched. */
export function useSeen(ref: RefObject<HTMLElement | null>, watch: boolean) {
	const [seen, setSeen] = useState(false);
	useEffect(() => {
		if (!watch || seen || !ref.current) return;
		const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: '200px' });
		observer.observe(ref.current);
		return () => observer.disconnect();
	}, [ref, watch, seen]);
	return seen;
}

/**
 * The picture or video of a part: the file itself when this device has it (or it is the user's own, or `open` asks for
 * it), and the small blurred still until then.
 */
export function useMedia(msg: Message | undefined, body: FileBody | null, open = false) {
	const fileId = body?.file_id;
	const [full, setFull] = useState<{ id: string; url: string } | null>(null);
	const [thumb, setThumb] = useState<{ id: string; url: string } | null>(null);
	const channelId = msg?.channel_id;
	const own = useAuthStore((s) => s.user?.id) === msg?.sender_id;

	useEffect(() => {
		if (!channelId || !body || !isMediaBody(body)) return;
		let url: string | null = null;
		let cancelled = false;
		const show = (data: BlobPart) => {
			if (cancelled) return;
			url = URL.createObjectURL(new Blob([data], { type: body.mime }));
			setFull({ id: body.file_id, url });
		};
		(async () => {
			const local = localFile(body.file_id);
			if (local) return show(local);
			const cached = await db.getCachedFile(body.file_id).catch(() => undefined);
			if (cached) return show(cached.data as BlobPart);
			if (own || open) show((await loadFileBytes(channelId, body, false)) as BlobPart);
		})().catch((err: unknown) => logger.warn('Could not open a picture', { error: String(err) }));
		return () => {
			cancelled = true;
			if (url) URL.revokeObjectURL(url);
		};
		// The body follows from the file id.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [channelId, fileId, own, open]);

	// On its own, so that it stays while the file itself loads.
	useEffect(() => {
		if (!channelId || !body || !isMediaBody(body) || localFile(body.file_id)) return;
		let url: string | null = null;
		let cancelled = false;
		thumbUrl(channelId, body)
			.then((u) => {
				if (!u) return;
				if (cancelled) return URL.revokeObjectURL(u);
				url = u;
				setThumb({ id: body.file_id, url: u });
			})
			.catch((err: unknown) => logger.warn('Could not open a preview', { error: String(err) }));
		return () => {
			cancelled = true;
			if (url) URL.revokeObjectURL(url);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [channelId, fileId]);

	return {
		full: full && full.id === fileId ? full.url : null,
		thumb: thumb && thumb.id === fileId ? thumb.url : null,
	};
}
