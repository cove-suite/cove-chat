/** The smallest module that uses a SIMD instruction. */
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

export function speechSupported(): boolean {
	return (
		typeof WebAssembly === 'object' &&
		typeof Worker === 'function' &&
		typeof DecompressionStream === 'function' &&
		typeof caches === 'object' &&
		typeof crypto?.subtle === 'object' &&
		typeof window.OfflineAudioContext === 'function' &&
		WebAssembly.validate(SIMD)
	);
}
