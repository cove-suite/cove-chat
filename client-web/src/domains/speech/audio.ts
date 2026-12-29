/** A recording as the engine takes it: mono, 16 kHz. Decoding resamples to the context's rate. */
export async function toPcm16k(bytes: Uint8Array): Promise<Float32Array> {
	const Offline = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
	const buffer = await new Offline(1, 1, 16000).decodeAudioData(bytes.slice().buffer as ArrayBuffer);
	const out = buffer.getChannelData(0).slice();
	for (let c = 1; c < buffer.numberOfChannels; c++) {
		const data = buffer.getChannelData(c);
		for (let i = 0; i < out.length; i++) out[i] += data[i];
	}
	if (buffer.numberOfChannels > 1) for (let i = 0; i < out.length; i++) out[i] /= buffer.numberOfChannels;
	return out;
}
