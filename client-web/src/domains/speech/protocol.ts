export type EngineJob =
	| { type: 'detect'; pcm: Float32Array; candidates: string[]; lid: string; vad: string }
	| { type: 'transcribe'; pcm: Float32Array; lang: string; model: string; vad: string; para: string };

export type EngineRequest = EngineJob & { id: number; wasm: { relaxed: string; plain: string } };

export type EngineReply = { id: number; ok: true; result: string | null } | { id: number; ok: false; error: string };
