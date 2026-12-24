import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { encryptBody, wsSendMessage } from '@/ws';
import { useCryptoStore } from '@/store/store';


beforeEach(() => {
	vi.useFakeTimers();
	useCryptoStore.getState().clearKeys();
});
afterEach(() => {
	vi.useRealTimers();
	useCryptoStore.getState().clearKeys();
});

it.each(['text', 'file', 'voice', 'poll', 'invite'] as const)('refuses a %s message without the key of the chat', async (type) => {
	const sent = wsSendMessage('c1', 'secret', type);
	await vi.advanceTimersByTimeAsync(5_000);
	await expect(sent).resolves.toBe(false);
});

it('never turns a text into plain bytes', async () => {
	await expect(encryptBody('c1', 'secret')).rejects.toThrow();
});

it('goes on as soon as the key arrives, encrypted', async () => {
	let settled = false;
	const sent = wsSendMessage('c1', 'secret', 'text').finally(() => (settled = true));
	await vi.advanceTimersByTimeAsync(1_000);
	expect(settled).toBe(false);
	useCryptoStore.getState().setChannelKey('c2', new Uint8Array(32));
	await vi.advanceTimersByTimeAsync(100);
	expect(settled).toBe(false);
	useCryptoStore.getState().setChannelKey('c1', new Uint8Array(32));
	vi.useRealTimers();
	await sent;
	const { ciphertext } = await encryptBody('c1', 'secret');
	expect(new TextDecoder().decode(ciphertext)).not.toContain('secret');
});
