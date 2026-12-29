import { Engine, instantiate } from './engine/engine';
import type { EngineReply, EngineRequest } from './protocol';
import { CACHE_NAME } from './storage';

let engine: Engine | null = null;

async function wasmBytes(urls: EngineRequest['wasm']): Promise<ArrayBuffer> {
	const get = async (url: string) => {
		const res = await fetch(url);
		if (!res.ok) throw new Error(`engine: ${res.status}`);
		return res.arrayBuffer();
	};
	// The relaxed-SIMD build gives the same text faster, where the browser has it.
	const relaxed = await get(urls.relaxed);
	return WebAssembly.validate(relaxed) ? relaxed : get(urls.plain);
}

/** A stored model file, unzipped. */
async function file(url: string): Promise<Uint8Array> {
	const res = await (await caches.open(CACHE_NAME)).match(url);
	if (!res?.body) throw new Error('model file missing');
	return new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

async function run(job: EngineRequest): Promise<string | null> {
	engine ??= new Engine(await instantiate(await wasmBytes(job.wasm)));
	if (job.type === 'detect') {
		engine.loadLid(await file(job.lid), await file(job.vad));
		return engine.detect(job.pcm, job.candidates);
	}
	if (!engine.hasModel(job.model)) {
		engine.loadModel(job.model, await file(job.model), await file(job.vad), await file(job.para));
	}
	return engine.transcribe(job.pcm, job.lang);
}

self.onmessage = async (e: MessageEvent<EngineRequest>) => {
	let reply: EngineReply;
	try {
		reply = { id: e.data.id, ok: true, result: await run(e.data) };
	} catch (err) {
		reply = { id: e.data.id, ok: false, error: String(err) };
	}
	self.postMessage(reply);
};
