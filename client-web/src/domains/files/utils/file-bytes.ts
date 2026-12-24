import { toast } from 'sonner';

import { apiGetFile } from '@/api/client';
import i18n from '@/i18n';
import { db } from '@/lib/db';
import { decryptAndDecompressFile } from '@/utils/file';
import { isWails } from '@/utils/wails';
import { base64ToBytes, bytesToBase64, getChannelKey } from '@/ws';
import { RevealFile, SaveFile } from '../../../wailsjs/go/main/App';

/**
 * The decrypted bytes of an uploaded file, from the local cache when it was opened before.
 *
 * @param audio - Audio is stored uncompressed.
 */
export async function loadFileBytes(
	channelId: string,
	meta: { file_id: string; nonce: string; mime: string },
	audio: boolean,
	onProgress?: (percent: number) => void,
): Promise<Uint8Array> {
	const cached = await db.getCachedFile(meta.file_id);
	if (cached) return cached.data;
	const key = getChannelKey(channelId);
	if (!key) throw new Error('Missing channel key');
	const encrypted = await apiGetFile(meta.file_id, onProgress ? (e) => onProgress(Math.round((e.loaded * 100) / (e.total as number))) : undefined);
	const bytes = await decryptAndDecompressFile(new Uint8Array(encrypted), base64ToBytes(meta.nonce), key, audio);
	await db.cacheFile(meta.file_id, bytes, meta.mime);
	return bytes;
}

/** Hands a decrypted file to the user: the desktop app's Downloads folder, or a download in the browser. */
export async function saveFileBytes(name: string | undefined, meta: { file_id: string; mime: string }, bytes: Uint8Array): Promise<void> {
	const filename = name || `file-${meta.file_id.substring(0, 8)}.${meta.mime.split('/')[1] || 'bin'}`;
	if (isWails()) {
		// The shell saves straight into <Downloads>/Cove (no dialog, like Telegram) and returns the final path.
		const savedPath = await SaveFile(filename, bytesToBase64(bytes as any));
		toast.success(i18n.t('downloads.savedTo', { path: 'Downloads/Cove' }), {
			description: filename,
			action: { label: i18n.t('downloads.showInFolder'), onClick: () => void RevealFile(savedPath) },
		});
		return;
	}
	const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: meta.mime }));
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	document.body.appendChild(a);
	a.click();
	document.body.removeChild(a);
	setTimeout(() => URL.revokeObjectURL(url), 100);
}
