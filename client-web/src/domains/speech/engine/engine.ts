/**
 * The C API of TinyASR (include/tinyasr.h and tinylid.h of github.com/dkaraush/tinyasr, Apache-2.0) over its
 * WebAssembly exports. No imports and no DOM, so the worker and a Node script can both run it.
 * Audio is mono float, 16 kHz.
 */

type Fn = (...args: number[]) => number;

export interface Exports {
	memory: WebAssembly.Memory;
	[name: string]: unknown;
}

export interface Word {
	text: string;
	join?: boolean;
}

export async function instantiate(wasm: ArrayBuffer): Promise<Exports> {
	const { instance } = await WebAssembly.instantiate(wasm, { env: { now: () => performance.now() / 1000 } });
	return instance.exports as unknown as Exports;
}

/** Words as running text: a space between words unless joined; paragraph marks arrive as words of line breaks. */
export function joinWords(words: Word[]): string {
	let out = '';
	for (const w of words) {
		if (out && !w.join && !out.endsWith('\n') && !w.text.startsWith('\n')) out += ' ';
		out += w.text;
	}
	return out.trim();
}

export class Engine {
	x: Exports;
	private lid = 0;
	private model = 0;
	private modelKey = '';

	constructor(x: Exports) {
		this.x = x;
	}

	private call(name: string, ...args: number[]): number {
		return (this.x[name] as Fn)(...args);
	}

	private bytes(): Uint8Array {
		return new Uint8Array(this.x.memory.buffer);
	}

	/** Runs [use] with a copy of [data] in wasm memory. */
	private with<T>(data: Uint8Array, run: (ptr: number, len: number) => T): T {
		const ptr = this.call('tinyasr_alloc', data.length);
		try {
			this.bytes().set(data, ptr);
			return run(ptr, data.length);
		} finally {
			this.call('tinyasr_dealloc', ptr, data.length);
		}
	}

	private withText<T>(text: string, run: (ptr: number) => T): T {
		return this.with(new TextEncoder().encode(`${text}\0`), use);
	}

	private withOut<T>(len: number, run: (ptr: number) => T): T {
		return this.with(new Uint8Array(len), use);
	}

	private string(ptr: number): string {
		const mem = this.bytes();
		let end = ptr;
		while (mem[end]) end++;
		return new TextDecoder().decode(mem.slice(ptr, end));
	}

	private withAudio<T>(pcm: Float32Array, run: (ptr: number) => T): T {
		return this.with(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), (ptr) => run(ptr));
	}

	/** Loads the language finder once. */
	loadLid(model: Uint8Array, vad: Uint8Array): void {
		if (this.lid) return;
		const lid = this.with(model, (p, n) => this.call('tinylid_load', p, n));
		if (!lid) throw new Error('language model not readable');
		if (this.with(vad, (p, n) => this.call('tinylid_set_vad', lid, p, n)) !== 0) throw new Error('speech finder not readable');
		this.lid = lid;
	}

	/** Which of [candidates] is spoken, or null when nobody speaks. Only the speech is heard. */
	detect(pcm: Float32Array, candidates: string[]): string | null {
		const head = pcm.subarray(0, 60 * 16000);
		return this.withText(candidates.join(','), (list) =>
			this.withOut(32, (out) =>
				this.withAudio(head, (audio) => {
					const rc = this.call('tinylid_detect', this.lid, audio, head.length, list, out, 32, 0);
					if (rc < 0) throw new Error('language finding failed');
					return rc === 1 ? this.string(out) : null;
				}),
			),
		);
	}

	hasModel(key: string): boolean {
		return this.model !== 0 && this.modelKey === key;
	}

	/** Loads a recognition model, dropping the one loaded before. */
	loadModel(key: string, model: Uint8Array, vad: Uint8Array, para: Uint8Array | null): void {
		if (this.hasModel(key)) return;
		this.freeModel();
		this.withOut(256, (err) => {
			const m = this.with(model, (mp, mn) => this.with(vad, (vp, vn) => this.call('tinyasr_load', mp, mn, vp, vn, err, 256)));
			if (!m) throw new Error(this.string(err) || 'model not readable');
			// Paragraphs are a nicety: a failure here leaves the text in one piece.
			if (para) this.with(para, (p, n) => this.call('tinyasr_set_para', m, p, n, err, 256));
			this.model = m;
			this.modelKey = key;
		});
	}

	languages(): string[] {
		const count = this.call('tinyasr_lang_count', this.model);
		return Array.from({ length: count }, (_, i) => this.string(this.call('tinyasr_lang', this.model, i)));
	}

	freeModel(): void {
		if (this.model) this.call('tinyasr_free', this.model);
		this.model = 0;
		this.modelKey = '';
	}

	/** The words of a whole recording in one language of the loaded model. */
	transcribe(pcm: Float32Array, lang: string): string {
		const file = this.withText(lang, (l) =>
			this.withOut(512, (err) => {
				// Beam 1 (greedy), as in the upstream page: beam 4 is about 20% slower in WebAssembly.
				const f = this.call('tinyasr_file_new', this.model, l, 1, err, 512);
				if (!f) throw new Error(this.string(err) || 'could not start');
				return f;
			}),
		);
		const words: Word[] = [];
		const drain = () => {
			for (let r = this.call('tinyasr_file_next', file); r; r = this.call('tinyasr_file_next', file)) {
				words.push(...(JSON.parse(this.string(r)) as Word[]));
			}
		};
		try {
			const step = 5 * 16000;
			for (let off = 0; off < pcm.length; off += step) {
				const part = pcm.subarray(off, off + step);
				this.withAudio(part, (p) => this.call('tinyasr_file_push', file, p, part.length));
				drain();
			}
			this.call('tinyasr_file_finish', file);
			drain();
		} finally {
			this.call('tinyasr_file_free', file);
		}
		return joinWords(words);
	}
}
