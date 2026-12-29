import { SpeechError } from './errors';
import type { ModelFile } from './manifest';
import { putFile, urlOf } from './storage';

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

/** Reads the whole body, reporting how much has arrived; never more than [size] bytes are taken. */
async function read(body: ReadableStream<Uint8Array>, size: number, onProgress?: (loaded: number) => void): Promise<Uint8Array> {
	const out = new Uint8Array(size);
	const reader = body.getReader();
	let loaded = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		if (loaded + value.length > size) {
			void reader.cancel();
			throw new SpeechError('failed');
		}
		out.set(value, loaded);
		loaded += value.length;
		onProgress?.(loaded);
	}
	if (loaded !== size) throw new SpeechError('stopped');
	return out;
}

/**
 * Downloads one file and keeps it, only when size and SHA-256 match the manifest.
 *
 * @throws {SpeechError} `offline` without a connection, `stopped` when it breaks off, `space` when the device is full,
 *   `failed` for a wrong or unreachable file. An abort rejects with `stopped`.
 */
export async function downloadFile(f: ModelFile, signal: AbortSignal, onProgress?: (loaded: number) => void): Promise<void> {
	let bytes: Uint8Array;
	let received = 0;
	try {
		const res = await fetch(urlOf(f), { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
		if (!res.ok || !res.body) throw new SpeechError('failed');
		bytes = await read(res.body, f.size, (n) => {
			received = n;
			onProgress?.(n);
		});
	} catch (err) {
		if (err instanceof SpeechError) throw err;
		throw new SpeechError(signal.aborted || received > 0 ? 'stopped' : 'offline', err);
	}
	if (hex(await crypto.subtle.digest('SHA-256', bytes as BufferSource)) !== f.sha256) throw new SpeechError('failed');
	if (signal.aborted) throw new SpeechError('stopped');
	try {
		await putFile(f, bytes);
	} catch (err) {
		throw new SpeechError((err as DOMException)?.name === 'QuotaExceededError' ? 'space' : 'failed', err);
	}
}
