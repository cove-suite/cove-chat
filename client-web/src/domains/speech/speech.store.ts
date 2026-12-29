import { create } from 'zustand';

import i18n from '@/i18n';
import { useAuthStore } from '@/store/store';
import { onWS } from '@/ws';
import { toPcm16k } from './audio';
import { downloadModel, ensureHelpers, hasHelpers, refreshStored, stopDownload } from './downloads.store';
import { runEngine } from './engine-client';
import { SpeechError, type SpeechProblem } from './errors';
import { allLanguages, baseLang, fixedChoice, HELPERS, modelFor } from './manifest';
import { useSpeechSettings } from './settings.store';
import { urlOf } from './storage';
import { dropText, loadText, saveText } from './transcripts';

export interface VoiceSource {
	/** The message id; anything unique for a message that is never stored. */
	key: string;
	channelId: string;
	/** False for Whisper: the text stays in memory. */
	persist: boolean;
	audio: () => Promise<Uint8Array>;
}

export interface VoiceItem {
	phase: 'working' | 'done' | 'error';
	/** Whether the lines under the waveform are open. */
	shown: boolean;
	/** `done`: empty means nobody speaks. */
	text?: string;
	/** `error`: `other` is a language that is not downloaded (only when Cove reads by itself). */
	problem?: SpeechProblem | 'other';
	/** The download this waits for, or would need. */
	model?: string;
	lang?: string;
}

export const useSpeech = create<{ items: Record<string, VoiceItem> }>()(() => ({ items: {} }));

const running = new Map<string, AbortController>();

function put(key: string, item: VoiceItem | null) {
	useSpeech.setState((s) => {
		const items = { ...s.items };
		if (item) items[key] = item;
		else delete items[key];
		return { items };
	});
}

/** Stops the work on a message and takes its lines away. */
export function forget(key: string): void {
	const job = running.get(key);
	if (job) {
		job.abort();
		running.delete(key);
		const model = useSpeech.getState().items[key]?.model;
		if (model) stopDownload(model);
	}
	put(key, null);
}

function reset() {
	for (const key of Object.keys(useSpeech.getState().items)) forget(key);
}

export function toggle(key: string): void {
	const item = useSpeech.getState().items[key];
	if (item) put(key, { ...item, shown: !item.shown });
}

/**
 * Turns a voice message into text. [manual] is a press on the button: it downloads what is missing. Otherwise only
 * what is on the device is used.
 */
export async function readAloud(src: VoiceSource, manual: boolean): Promise<void> {
	if (running.has(src.key)) return;
	const job = new AbortController();
	running.set(src.key, job);
	const { signal } = job;
	const show = (item: VoiceItem) => {
		if (!signal.aborted) put(src.key, item);
	};
	const working = (more?: Partial<VoiceItem>) => show({ phase: 'working', shown: true, ...more });
	const done = async (text: string) => {
		if (signal.aborted) return;
		if (src.persist) {
			await saveText(src.key, src.channelId, text);
			// Deleted or signed out while it was being written.
			if (signal.aborted) return dropText(src.key);
		}
		show({ phase: 'done', shown: true, text });
	};
	let model: string | undefined;
	let lang: string | undefined;
	try {
		const saved = src.persist ? await loadText(src.key) : undefined;
		if (saved !== undefined) return show({ phase: 'done', shown: true, text: saved });
		const find = useSpeechSettings.getState().findLanguage;
		let stored = await refreshStored();
		if (!manual && (!stored.size || !(await hasHelpers(find)))) return;
		working();
		if (manual) {
			model = 'helpers';
			working({ model });
			await ensureHelpers(find);
			model = undefined;
		}
		working();
		const pcm = await toPcm16k(await src.audio());
		const appLang = baseLang(i18n.language);
		let chosen;
		if (find) {
			const code = await runEngine(
				{ type: 'detect', pcm: pcm.slice(), candidates: allLanguages(appLang), lid: urlOf(HELPERS.lid), vad: urlOf(HELPERS.vad) },
				signal,
			);
			if (code === null) return await done('');
			const found = modelFor(code, stored);
			if (!found) throw new SpeechError('failed');
			chosen = { model: found, lang: code };
		} else {
			chosen = fixedChoice(appLang, stored);
		}
		lang = chosen.lang;
		if (!stored.has(chosen.model.id)) {
			if (!manual) return show({ phase: 'error', shown: true, problem: 'other', model: chosen.model.id, lang });
			model = chosen.model.id;
			working({ model, lang });
			await downloadModel(model);
			stored = await refreshStored();
		}
		if (signal.aborted) return;
		working({ lang });
		const text = await runEngine(
			{ type: 'transcribe', pcm: pcm.slice(), lang, model: urlOf(chosen.model), vad: urlOf(HELPERS.vad), para: urlOf(HELPERS.para) },
			signal,
		);
		await done(text ?? '');
	} catch (err) {
		show({ phase: 'error', shown: true, problem: err instanceof SpeechError ? err.problem : 'failed', model, lang });
	} finally {
		if (running.get(src.key) === job) {
			running.delete(src.key);
			// Gave up without anything to say: no spinner stays behind.
			if (useSpeech.getState().items[src.key]?.phase === 'working') put(src.key, null);
		}
	}
}

onWS('message_delete', (payload: unknown) => {
	const id = (payload as { message_id?: string } | null)?.message_id;
	if (id) forget(id);
});
window.addEventListener('cove:voice-texts-cleared', reset);
useAuthStore.subscribe((state, prev) => {
	if (state.user?.id !== prev.user?.id) reset();
});
