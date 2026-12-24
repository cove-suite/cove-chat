import { encryptAndUploadFile, type UploadedEncryptedFile } from '@/domains/files/utils/upload-encrypted-file';
import { describeMedia } from '@/domains/messages/hooks/use-attachments';
import { mentionMetaFor } from '@/domains/messages/utils/mention-meta';
import { readMediaInfo } from '@/domains/uploads/utils/media-info';
import { useAppStore, useAuthStore } from '@/store/store';
import type { Channel, Message } from '@/types/api';
import { logger } from '@/utils/logger';
import { playNotificationSound } from '@/utils/notifications';
import { decryptMessage, getChannelKey, onWS, wsSendMessage } from '@/ws';

import { fileBody, type GroupFields } from './utils/group';
import { isMediaFile, planSend } from './utils/plan';
import { newId, useOutbox, type OutItem, type Picked } from './store/outbox.store';

/** Uploads that run at the same time, over every chat. */
const UPLOADS = 2;
/** A message the server has not echoed by then counts as not sent. */
const ECHO_MS = 15_000;
/** The row hides an item as soon as the real message is listed; the item itself is dropped a moment later. */
const LINGER_MS = 1500;

/** Moves on when the outbox is reset; work started before that stops where it is. */
let epoch = 0;
let active = 0;
const waiting: (() => void)[] = [];
async function slot(at: number, work: () => Promise<void>): Promise<void> {
	while (at === epoch && active >= UPLOADS) await new Promise<void>((resolve) => waiting.push(resolve));
	if (at !== epoch) return;
	active += 1;
	try {
		await work();
	} finally {
		if (at === epoch) {
			active -= 1;
			waiting.shift()?.();
		}
	}
}

/** What a retry needs to send an item exactly as it would have gone out the first time. */
interface Send {
	epoch: number;
	batchId: string;
	channel: Pick<Channel, 'id' | 'member_names' | 'members' | 'user_role'>;
	groupId?: string;
	size: number;
	caption?: string;
	/** The lowest place that has gone out. Items at or before it carry the caption, so that the lowest one has it. */
	captionPos: number;
	replyToId?: string;
}
const sends = new Map<string, Send>();
const uploaded = new Map<string, { result: UploadedEncryptedFile; extra: Record<string, unknown> }>();
/** The files of this session by file id, so that their own messages show at once. */
const sentFiles = new Map<string, File>();
export const localFile = (fileId: string): File | undefined => sentFiles.get(fileId);

const item = (batchId: string, itemId: string) => useOutbox.getState().batches.find((b) => b.id === batchId)?.items.find((i) => i.id === itemId);

async function upload(send: Send, it: OutItem): Promise<void> {
	const { patch, setProgress } = useOutbox.getState();
	const { batchId, epoch: at } = send;
	const channelId = send.channel.id;
	const current = () => at === epoch;
	await slot(at, async () => {
		try {
			const channelKey = getChannelKey(channelId);
			if (!channelKey) throw new Error('Missing channel key');
			const described = await describeMedia(it.file, it.asDocument);
			const video = it.file.type.startsWith('video/');
			const size = !it.asDocument && (video || it.file.type.startsWith('image/')) ? await readMediaInfo(it.file, video ? 'video' : 'image') : {};
			if (!current()) return;
			const result = await encryptAndUploadFile({
				file: it.file,
				channelKey,
				channelId,
				asDocument: it.asDocument,
				onProgress: (percent) => current() && setProgress(it.id, percent),
				keep: current,
			});
			if (!current()) return;
			uploaded.set(it.id, { result, extra: { ...described, width: size.width || undefined, height: size.height || undefined } });
			sentFiles.set(result.fileId, it.file);
			patch(batchId, it.id, { fileId: result.fileId, width: size.width, height: size.height });
			setProgress(it.id, 100);
		} catch (err) {
			if (!current()) return;
			logger.error('Failed to upload a file', { error: String(err) });
			patch(batchId, it.id, { status: 'failed' });
		}
	});
}

async function deliver(send: Send, itemId: string): Promise<boolean> {
	const it = item(send.batchId, itemId);
	const up = uploaded.get(itemId);
	if (send.epoch !== epoch || !it || !up) return false;
	const { patch } = useOutbox.getState();
	const caption = send.caption && it.pos <= send.captionPos ? send.caption : undefined;
	const group: GroupFields | undefined = send.groupId ? { group_id: send.groupId, group_pos: it.pos, group_size: send.size } : undefined;
	let ok = false;
	try {
		// Nothing of a file message leaves without the chat's key.
		if (useAppStore.getState().wsState === 'connected' && getChannelKey(send.channel.id)) {
			ok = await wsSendMessage(
				send.channel.id,
				up.result.metadata({ ...up.extra, caption }),
				'file',
				'zstd',
				send.replyToId,
				caption ? mentionMetaFor(send.channel, useAuthStore.getState().user?.id, caption) : undefined,
				undefined,
				undefined,
				group,
			);
		}
	} catch (err) {
		logger.error('Failed to send a file', { error: String(err) });
	}
	if (send.epoch !== epoch) return false;
	patch(send.batchId, itemId, { status: ok ? 'sent' : 'failed' });
	if (ok) {
		send.captionPos = Math.min(send.captionPos, it.pos);
		// The reply belongs to the first message that goes out.
		send.replyToId = undefined;
		setTimeout(() => {
			if (item(send.batchId, itemId)?.status === 'sent') patch(send.batchId, itemId, { status: 'failed' });
		}, ECHO_MS);
	}
	return ok;
}

/** Takes a delivered item out of the outbox, with everything kept to send it. */
function forget(batchId: string, itemId: string): void {
	const url = item(batchId, itemId)?.url;
	useOutbox.getState().drop(batchId, itemId);
	uploaded.delete(itemId);
	if (url) URL.revokeObjectURL(url);
	if (!useOutbox.getState().batches.some((b) => b.id === batchId)) sends.delete(batchId);
}

/** Empties the outbox: its files belong to the account that picked them. */
export function resetOutbox(): void {
	epoch += 1;
	active = 0;
	const { batches, picked } = useOutbox.getState();
	for (const batch of batches) for (const it of batch.items) if (it.url) URL.revokeObjectURL(it.url);
	sends.clear();
	uploaded.clear();
	sentFiles.clear();
	queues.clear();
	if (batches.length || Object.keys(picked).length) useOutbox.setState({ batches: [], picked: {}, progress: {} });
	waiting.splice(0).forEach((wake) => wake());
}

/** The server's copy of one of these files is here: its place in the outbox is given up. */
export function settle(fileId: string): void {
	for (const batch of useOutbox.getState().batches) {
		const it = batch.items.find((i) => i.fileId === fileId);
		if (!it) continue;
		if (it.status !== 'sent') useOutbox.getState().patch(batch.id, it.id, { status: 'sent' });
		setTimeout(() => forget(batch.id, it.id), LINGER_MS);
	}
}

onWS('message', (payload) => {
	const msg = payload as Message;
	if (msg.type !== 'file' || msg.sender_id !== useAuthStore.getState().user?.id) return;
	if (!useOutbox.getState().batches.some((b) => b.channelId === msg.channel_id)) return;
	void decryptMessage(msg).then((text) => {
		const body = fileBody(text);
		if (body) settle(body.file_id);
	});
});

/** The server refused one part. A place that is taken means it had arrived; after an hour a file goes on its own. */
onWS('message_error', (payload) => {
	const error = payload as { channel_id?: string; code?: string; group_id?: string; group_pos?: number } | null;
	if (!error?.group_id) return;
	const batch = useOutbox.getState().batches.find((b) => b.channelId === error.channel_id && b.groupId === error.group_id);
	const it = batch?.items.find((i) => i.pos === error.group_pos);
	const send = batch && sends.get(batch.id);
	if (!batch || !it || !send) return;
	const { patch } = useOutbox.getState();
	if (error.code === 'group_position_taken') {
		forget(batch.id, it.id);
	} else if (error.code === 'group_closed') {
		send.groupId = undefined;
		send.caption = undefined;
		void deliver(send, it.id);
	} else {
		patch(batch.id, it.id, { status: 'failed' });
	}
});

/** The order messages leave in, per chat. */
const queues = new Map<string, Promise<unknown>>();

export interface SendRequest {
	channel: Channel;
	picked: Picked[];
	/** "Send as one message"; false as well when the server has no groups. */
	asOne: boolean;
	caption: string;
	replyToId?: string;
}

/**
 * Puts the files in the chat at once and sends them: two uploads at a time, and when those of a message have ended its
 * parts go out in order. It runs on when the chat is left. Returns the ids of the items in the order they are shown.
 */
export function sendPicked({ channel, picked, asOne, caption, replyToId }: SendRequest): string[] {
	const ids: string[] = [];
	const plan = planSend(picked, asOne);
	plan.forEach((planned, n) => {
		const batchId = newId();
		const items: OutItem[] = planned.items.map((p, pos) => ({
			id: p.id,
			file: p.file,
			asDocument: p.asDocument,
			pos,
			status: 'uploading',
			url: isMediaFile(p) || (p.asDocument && p.file.type.startsWith('image/')) ? URL.createObjectURL(p.file) : undefined,
		}));
		ids.push(...items.map((i) => i.id));
		const send: Send = {
			epoch,
			batchId,
			channel,
			groupId: planned.group ? newId().replace(/[^A-Za-z0-9_-]/g, '') : undefined,
			size: items.length,
			caption: n === 0 && caption.trim() ? caption.trim() : undefined,
			captionPos: Infinity,
			replyToId: n === 0 ? replyToId : undefined,
		};
		sends.set(batchId, send);
		useOutbox.getState().add({ id: batchId, channelId: channel.id, groupId: send.groupId, caption: send.caption, createdAt: new Date().toISOString(), items });
		const uploads = Promise.all(items.map((it) => upload(send, it)));
		const turn = Promise.all([queues.get(channel.id), uploads]).then(async () => {
			const ready = items.filter((it) => uploaded.has(it.id));
			// The number sent; a group needs two at least, so a lone survivor keeps room for the retried one.
			send.size = Math.max(2, ready.length);
			let sound = false;
			for (const it of ready) sound = (await deliver(send, it.id)) || sound;
			if (sound) playNotificationSound('file-upload');
		});
		queues.set(channel.id, turn.catch((err: unknown) => logger.error('Failed to send files', { error: String(err) })));
	});
	return ids;
}

/** Tries one failed file again, in its own place. */
export async function retryItem(batchId: string, itemId: string): Promise<void> {
	const send = sends.get(batchId);
	const it = item(batchId, itemId);
	if (!send || !it || it.status !== 'failed') return;
	useOutbox.getState().patch(batchId, itemId, { status: 'uploading' });
	if (!uploaded.has(itemId)) await upload(send, it);
	if (uploaded.has(itemId)) await deliver(send, itemId);
}
