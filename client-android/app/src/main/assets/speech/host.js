/* Hands jobs from the app's message port to the worker and back. Nothing else runs on this page. */
'use strict';

// The smallest module that uses a SIMD instruction.
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

let port = null;
let current = 0;

onmessage = (e) => {
	if (port || e.data !== 'port' || !e.ports[0]) return;
	port = e.ports[0];
	const reply = (message) => port.postMessage(JSON.stringify(message));
	const simd = typeof WebAssembly === 'object' && WebAssembly.validate(SIMD);
	const worker = simd ? new Worker('worker.js') : null;
	if (worker) {
		worker.onmessage = (m) => reply(m.data);
		worker.onerror = (err) => reply({ id: current, ok: false, error: String(err.message) });
		port.onmessage = (m) => {
			const job = JSON.parse(m.data);
			current = job.id;
			worker.postMessage(job);
		};
	}
	reply({ ready: true, simd });
};
