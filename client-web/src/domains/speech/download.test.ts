import { webcrypto } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { downloadFile } from './download';
import { hasFile, urlOf } from './storage';
import { fakeCaches } from './test-fakes';

const bytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
const file = { file: 'x.tzf.gz', size: 6, sha256: '' };

const body = (...parts: Uint8Array[]) =>
	new ReadableStream<Uint8Array>({
		start(c) {
			for (const p of parts) c.enqueue(p);
			c.close();
		},
	});
const serve = (...parts: Uint8Array[]) => vi.fn(async (url: string) => ({ ok: url.length > 0, body: body(...parts) }));
const signal = () => new AbortController().signal;

beforeAll(async () => {
	const digest = await webcrypto.subtle.digest('SHA-256', bytes);
	file.sha256 = Buffer.from(digest).toString('hex');
});
afterEach(() => vi.unstubAllGlobals());

function setup(fetch: unknown, quota = false) {
	const store = fakeCaches(quota);
	vi.stubGlobal('caches', store.caches);
	vi.stubGlobal('crypto', webcrypto);
	vi.stubGlobal('fetch', fetch);
	return store;
}

describe('model download', () => {
	it('keeps a file whose size and hash match, and reports progress', async () => {
		const fetch = serve(bytes.slice(0, 2), bytes.slice(2));
		const store = setup(fetch);
		const seen: number[] = [];
		await downloadFile(file, signal(), (n) => seen.push(n));
		expect(seen).toEqual([2, 6]);
		expect(store.files.get(urlOf(file))).toEqual(bytes);
		expect(fetch.mock.calls[0][0]).toContain('/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models/x.tzf.gz');
		expect(await hasFile(file)).toBe(true);
	});

	it.each([
		['a wrong hash', serve(new Uint8Array(6)), 'failed'],
		['too many bytes', serve(bytes, bytes), 'failed'],
		['a short body', serve(bytes.slice(0, 3)), 'stopped'],
		['no connection', vi.fn(async () => Promise.reject(new TypeError('offline'))), 'offline'],
		['a missing file', vi.fn(async () => ({ ok: false })), 'failed'],
	])('throws away %s', async (_name, fetch, problem) => {
		const store = setup(fetch);
		await expect(downloadFile(file, signal())).rejects.toMatchObject({ problem });
		expect(store.files.size).toBe(0);
	});

	it('stops on abort', async () => {
		const abort = new AbortController();
		const store = setup(serve(bytes));
		await expect(downloadFile(file, abort.signal, () => abort.abort())).rejects.toMatchObject({ problem: 'stopped' });
		expect(store.files.size).toBe(0);
	});

	it('says when the device is full', async () => {
		setup(serve(bytes), true);
		await expect(downloadFile(file, signal())).rejects.toMatchObject({ problem: 'space' });
	});
});
