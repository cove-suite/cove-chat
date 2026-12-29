import { afterEach, describe, expect, it, vi } from 'vitest';

import { closeEngine, IDLE_MS, runEngine } from './engine-client';

class FakeWorker {
	static all: FakeWorker[] = [];
	sent: { id: number }[] = [];
	terminated = false;
	onmessage: ((e: { data: unknown }) => void) | null = null;
	onerror: (() => void) | null = null;
	constructor() {
		FakeWorker.all.push(this);
	}
	postMessage(m: { id: number }) {
		this.sent.push(m);
	}
	terminate() {
		this.terminated = true;
	}
	answer(result: string) {
		this.onmessage?.({ data: { id: this.sent.at(-1)!.id, ok: true, result } });
	}
}

const job = { type: 'detect' as const, pcm: new Float32Array(1), candidates: ['en'], lid: 'l', vad: 'v' };
const tick = () => vi.advanceTimersByTimeAsync(0);

afterEach(() => {
	closeEngine();
	FakeWorker.all = [];
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('speech engine queue', () => {
	it('runs one job at a time and closes the worker after a rest', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('Worker', FakeWorker);
		const signal = new AbortController().signal;
		const first = runEngine(job, signal);
		const second = runEngine(job, signal);
		await tick();
		const [w] = FakeWorker.all;
		expect(w.sent).toHaveLength(1);
		w.answer('one');
		await expect(first).resolves.toBe('one');
		await tick();
		expect(w.sent).toHaveLength(2);
		w.answer('two');
		await expect(second).resolves.toBe('two');
		expect(w.terminated).toBe(false);
		await vi.advanceTimersByTimeAsync(IDLE_MS);
		expect(w.terminated).toBe(true);
	});

	it('cancels a running job and goes on with a fresh worker', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('Worker', FakeWorker);
		const abort = new AbortController();
		const first = runEngine(job, abort.signal);
		const failed = expect(first).rejects.toMatchObject({ problem: 'stopped' });
		const second = runEngine(job, new AbortController().signal);
		await tick();
		abort.abort();
		await failed;
		await tick();
		expect(FakeWorker.all[0].terminated).toBe(true);
		FakeWorker.all[1].answer('next');
		await expect(second).resolves.toBe('next');
	});
});
