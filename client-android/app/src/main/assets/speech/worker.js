/* One job at a time: detect the language, or transcribe (web domains/speech/worker.ts). */
'use strict';
importScripts('engine.js');

let engine = null;

async function bytes(url) {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`${url}: ${res.status}`);
	return new Uint8Array(await res.arrayBuffer());
}

async function run(job) {
	if (!engine) {
		// The relaxed-SIMD build gives the same text faster, where the WebView has it.
		const relaxed = await bytes('tinyasr-relaxed.wasm');
		const wasm = WebAssembly.validate(relaxed) ? relaxed : await bytes('tinyasr.wasm');
		engine = new SpeechEngine.Engine(await SpeechEngine.instantiate(wasm));
	}
	const pcm = new Float32Array((await bytes(job.audio)).buffer);
	if (job.type === 'detect') {
		engine.loadLid(await bytes(job.lid), await bytes(job.vad));
		return engine.detect(pcm, job.candidates);
	}
	if (!engine.hasModel(job.model)) {
		engine.loadModel(job.model, await bytes(job.model), await bytes(job.vad), await bytes(job.para));
	}
	return engine.transcribe(pcm, job.lang);
}

onmessage = async (e) => {
	try {
		postMessage({ id: e.data.id, ok: true, result: await run(e.data) });
	} catch (err) {
		postMessage({ id: e.data.id, ok: false, error: String(err) });
	}
};
