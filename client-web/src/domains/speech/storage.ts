import { HELPERS, MODELS, MODELS_URL, type ModelFile } from './manifest';

/**
 * Downloaded model files, kept in the Cache API under their GitHub address. They are public data, not the user's, so
 * signing out keeps them. The worker reads them from here too.
 */
export const CACHE_NAME = 'cove-speech-v1';

export const urlOf = (f: ModelFile): string => MODELS_URL + f.file;

const open = () => caches.open(CACHE_NAME);

export async function hasFile(f: ModelFile): Promise<boolean> {
	return !!(await (await open()).match(urlOf(f)));
}

/** @throws a QuotaExceededError when the device has no room. */
export async function putFile(f: ModelFile, bytes: Uint8Array): Promise<void> {
	// Without this the browser may delete the models by itself when space runs low.
	void navigator.storage?.persist?.().catch(() => false);
	await (await open()).put(urlOf(f), new Response(bytes as BodyInit, { headers: { 'Content-Type': 'application/gzip' } }));
}

export async function removeFile(f: ModelFile): Promise<void> {
	await (await open()).delete(urlOf(f));
}

/** The ids of the models on this device. Files of an earlier commit do not count. */
export async function storedModels(): Promise<string[]> {
	const keys = new Set((await (await open()).keys()).map((r) => r.url));
	return MODELS.filter((m) => keys.has(new URL(urlOf(m)).href)).map((m) => m.id);
}

export const removeHelpers = () => Promise.all(Object.values(HELPERS).map(removeFile));
