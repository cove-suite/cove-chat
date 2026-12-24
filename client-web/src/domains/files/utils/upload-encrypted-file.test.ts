import { beforeEach, expect, it, vi } from 'vitest';

import { encryptAndUploadFile } from './upload-encrypted-file';

const db = vi.hoisted(() => ({ cacheFile: vi.fn(async () => {}), files: { delete: vi.fn(async () => {}) } }));
vi.mock('@/lib/db', () => ({ db }));
vi.mock('@/api/client', () => ({ apiUploadFile: async () => ({ id: 'f1' }) }));
vi.mock('@/utils/file', () => ({
	encryptAndCompressFile: async () => ({ ciphertext: new Uint8Array(1), mimeType: 'text/plain', rawBytes: new Uint8Array(1), originalSize: 1, nonce: new Uint8Array(12), fileName: 'a.txt' }),
}));
vi.mock('@/ws', () => ({ bytesToBase64: () => '' }));

const upload = (keep?: () => boolean) => encryptAndUploadFile({ file: new File(['x'], 'a.txt'), channelKey: new Uint8Array(32), channelId: 'c1', keep });

beforeEach(() => vi.clearAllMocks());

it('keeps the plaintext on this device unless the account it was for is gone', async () => {
	await upload();
	expect(db.cacheFile).toHaveBeenCalledTimes(1);
	await upload(() => false);
	expect(db.cacheFile).toHaveBeenCalledTimes(1);
});
