import { SpeechError } from './errors';
import type { EngineJob, EngineReply } from './protocol';
import plain from './engine/tinyasr.wasm?url';
import relaxed from './engine/tinyasr-relaxed.wasm?url';

/** The engine holds about 120 MB; a short rest closes it. */
export const IDLE_MS = 30_000;

let worker: Worker | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<unknown> = Promise.resolve();
let seq = 0;

export function closeEngine(): void {
	clearTimeout(idle);
	worker?.terminate();
	worker = null;
}

function send(job: EngineJob, signal: AbortSignal): Promise<string | null> {
	return new Promise((resolve, reject) => {
		if (signal.aborted) return reject(new SpeechError('stopped'));
		clearTimeout(idle);
		const w = (worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
		const id = ++seq;
		const end = (close: boolean) => {
			signal.removeEventListener('abort', abort);
			w.onmessage = w.onerror = null;
			clearTimeout(idle);
			// A failed or cancelled job leaves the engine in an unknown state: start clean next time.
			if (close) closeEngine();
			else idle = setTimeout(closeEngine, IDLE_MS);
		};
		const abort = () => {
			end(true);
			reject(new SpeechError('stopped'));
		};
		signal.addEventListener('abort', abort);
		w.onmessage = (e: MessageEvent<EngineReply>) => {
			const reply = e.data;
			if (reply.id !== id) return;
			end(!reply.ok);
			if (reply.ok) resolve(reply.result);
			else reject(new SpeechError('failed', reply.error));
		};
		w.onerror = (e) => {
			end(true);
			reject(new SpeechError('failed', e.message));
		};
		w.postMessage({ ...job, id, wasm: { relaxed, plain } });
	});
}

/** Runs one job at a time, in the order asked. */
export function runEngine(job: EngineJob, signal: AbortSignal): Promise<string | null> {
	const next = queue.then(() => send(job, signal));
	queue = next.catch(() => {});
	return next;
}
