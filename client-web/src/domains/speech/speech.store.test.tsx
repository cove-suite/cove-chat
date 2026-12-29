import { webcrypto } from 'node:crypto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setCacheKeyProvider } from '@/lib/cacheCrypto';
import { db } from '@/lib/db';
import { VoiceTextBody, VoiceTextButton } from './components/voice-text';
import { useDownloads } from './downloads.store';
import { useSpeechSettings } from './settings.store';
import { forget, readAloud, useSpeech } from './speech.store';
import './strings/register';
import { fakeCaches } from './test-fakes';

const engine = vi.hoisted(() => ({ run: vi.fn() }));
const downloads = vi.hoisted(() => ({ file: vi.fn() }));
vi.mock('./engine-client', () => ({ runEngine: engine.run }));
vi.mock('./audio', () => ({ toPcm16k: async () => new Float32Array(16) }));
vi.mock('./download', () => ({ downloadFile: downloads.file }));

const texts = new Map<string, { id: string; channel_id: string; text: string }>();
let caches: ReturnType<typeof fakeCaches>;
const audio = vi.fn(async () => new Uint8Array(4));
const props = { id: 'm1', channelId: 'c1', persist: true, audio };
const source = { key: 'm1', channelId: 'c1', persist: true, audio };
const item = () => useSpeech.getState().items.m1;

beforeEach(async () => {
	vi.stubGlobal('crypto', webcrypto);
	const key = await webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
	setCacheKeyProvider(async () => key as CryptoKey);
	caches = fakeCaches();
	vi.stubGlobal('caches', caches.caches);
	texts.clear();
	vi.spyOn(db.voiceTexts, 'get').mockImplementation(((id: string) => Promise.resolve(texts.get(id))) as never);
	vi.spyOn(db.voiceTexts, 'put').mockImplementation(((row: { id: string; channel_id: string; text: string }) => Promise.resolve(texts.set(row.id, row))) as never);
	vi.spyOn(db.voiceTexts, 'delete').mockImplementation(((id: string) => Promise.resolve(void texts.delete(id))) as never);
	downloads.file.mockReset().mockImplementation(async (f: { file: string }) => {
		caches.files.set(`https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models/${f.file}`, new Uint8Array(1));
	});
	engine.run.mockReset().mockImplementation(async (job: { type: string }) => (job.type === 'detect' ? 'tr' : 'merhaba'));
	useSpeechSettings.setState({ autoShow: false, findLanguage: true });
});

afterEach(() => {
	cleanup();
	forget('m1');
	useDownloads.setState({ stored: new Set(), running: {}, failed: {} });
	setCacheKeyProvider(null);
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('reading a voice message', () => {
	it('downloads what is missing on a press, keeps the text sealed and is instant next time', async () => {
		await readAloud(source, true);
		expect(downloads.file.mock.calls.map((c) => c[0].file)).toEqual(['tinylid.bin.gz', 'silero_vad.onnx.gz', 'tinypar.tpar.gz', 'tr-az.tzf.gz']);
		expect(item()).toMatchObject({ phase: 'done', shown: true, text: 'merhaba' });
		expect(texts.get('m1')!.text).toMatch(/^enc1:/);
		useSpeech.setState({ items: {} });
		engine.run.mockClear();
		await readAloud(source, true);
		expect(item()).toMatchObject({ text: 'merhaba' });
		expect(engine.run).not.toHaveBeenCalled();
	});

	it('never stores the text of a Whisper message', async () => {
		await readAloud({ ...source, persist: false }, true);
		expect(item().text).toBe('merhaba');
		expect(texts.size).toBe(0);
	});

	it('by itself never downloads', async () => {
		await readAloud(source, false);
		expect(downloads.file).not.toHaveBeenCalled();
		expect(item()).toBeUndefined();
	});

	it('by itself names a language that is not downloaded', async () => {
		await readAloud(source, true);
		useSpeech.setState({ items: {} });
		texts.clear();
		downloads.file.mockClear();
		engine.run.mockResolvedValueOnce('ar');
		await readAloud(source, false);
		expect(downloads.file).not.toHaveBeenCalled();
		expect(item()).toMatchObject({ phase: 'error', problem: 'other', model: 'ar', lang: 'ar' });
	});

	it('keeps nothing for a message deleted while it is read', async () => {
		let answer: (v: string) => void = () => {};
		engine.run.mockImplementation((job: { type: string }) => (job.type === 'detect' ? Promise.resolve('tr') : new Promise((r) => (answer = r))));
		const reading = readAloud(source, true);
		await waitFor(() => expect(engine.run).toHaveBeenCalledTimes(2));
		forget('m1');
		answer('late');
		await reading;
		expect(item()).toBeUndefined();
		expect(texts.size).toBe(0);
	});

	it('removes the text with the message and with storage', async () => {
		vi.spyOn(db.messages, 'delete').mockResolvedValue(undefined as never);
		vi.spyOn(db.messages, 'clear').mockResolvedValue(undefined as never);
		vi.spyOn(db.files, 'clear').mockResolvedValue(undefined as never);
		const clear = vi.spyOn(db.voiceTexts, 'clear').mockResolvedValue(undefined as never);
		texts.set('gone', { id: 'gone', channel_id: 'c', text: 'x' });
		await db.deleteMessage('gone');
		expect(texts.has('gone')).toBe(false);
		await readAloud(source, true);
		await db.clearCategory('all');
		expect(clear).toHaveBeenCalled();
		expect(item()).toBeUndefined();
	});
});

const bubble = () =>
	render(
		<>
			<VoiceTextButton {...props} />
			<VoiceTextBody {...props} />
		</>,
	);

describe('the voice bubble', () => {
	it('shows the text and hides it with the same button', async () => {
		bubble();
		fireEvent.click(screen.getByRole('button', { name: 'Show as text' }));
		const text = await screen.findByTestId('voice-text');
		expect(text.textContent).toBe('merhaba');
		expect(text.getAttribute('dir')).toBe('auto');
		fireEvent.click(screen.getByRole('button', { name: 'Hide the text' }));
		expect(screen.queryByTestId('voice-text')).toBeNull();
	});

	it.each([
		[{ phase: 'done', shown: true, text: '' }, 'No speech in this message.'],
		[{ phase: 'error', shown: true, problem: 'stopped' }, 'The download stopped. Try again'],
		[{ phase: 'error', shown: true, problem: 'failed' }, 'Couldn’t read this one. Try again'],
		[{ phase: 'error', shown: true, problem: 'offline' }, 'No connection. Try again'],
		[{ phase: 'error', shown: true, problem: 'space' }, 'Not enough space on this device. Try again'],
		[{ phase: 'error', shown: true, problem: 'other', model: 'tr-az', lang: 'tr' }, 'This sounds like Turkish. Download it, 31 MB'],
	] as const)('says what happened: %o', (state, line) => {
		useSpeech.setState({ items: { m1: state } });
		bubble();
		expect(screen.getByRole('status').textContent).toBe(line);
	});

	it('shows the download', () => {
		useSpeech.setState({ items: { m1: { phase: 'working', shown: true, model: 'tr-az', lang: 'tr' } } });
		useDownloads.setState({ running: { 'tr-az': { loaded: 14e6, total: 31313514 } } });
		bubble();
		expect(screen.getByText('Downloading Turkish, 14 of 31 MB')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Stop' }).getAttribute('aria-busy')).toBe('true');
	});
});
