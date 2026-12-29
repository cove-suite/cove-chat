import { decryptText, encryptText } from '@/lib/cacheCrypto';
import { db } from '@/lib/db';

/**
 * Voice texts kept on this device next to the message cache, sealed under the same key. They are removed with the
 * message, when storage is cleared and on sign-out (see lib/db.ts). Any failure behaves as "not kept".
 */
export async function loadText(id: string): Promise<string | undefined> {
	try {
		const row = await db.voiceTexts.get(id);
		return row && (await decryptText(row.text));
	} catch {
		return undefined;
	}
}

export async function saveText(id: string, channelId: string, text: string): Promise<void> {
	try {
		await db.voiceTexts.put({ id, channel_id: channelId, text: await encryptText(text) });
	} catch {
		// Locked or no storage: never store it in the clear.
	}
}

export async function dropText(id: string): Promise<void> {
	await db.voiceTexts.delete(id).catch(() => {});
}
