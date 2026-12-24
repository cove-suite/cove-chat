import { describe, expect, it } from 'vitest';
import { withOpusDtx } from './sdp';

const sdp = (...lines: string[]) => lines.join('\r\n') + '\r\n';

describe('withOpusDtx', () => {
	it('adds usedtx=1 to the Opus of the microphone only, not to shared screen audio', () => {
		const input = sdp(
			'v=0',
			'm=audio 9 UDP/TLS/RTP/SAVPF 111 63 0',
			'a=rtpmap:111 opus/48000/2',
			'a=fmtp:111 minptime=10;useinbandfec=1',
			'a=rtpmap:63 red/48000/2',
			'a=fmtp:63 111/111',
			'a=rtpmap:0 PCMU/8000',
			'm=video 9 UDP/TLS/RTP/SAVPF 96',
			'a=rtpmap:96 H264/90000',
			'a=fmtp:96 packetization-mode=1',
			'm=audio 9 UDP/TLS/RTP/SAVPF 109',
			'a=fmtp:109 useinbandfec=1',
			'a=rtpmap:109 OPUS/48000/2',
		);
		expect(withOpusDtx(input)).toBe(
			input.replace('useinbandfec=1\r\na=rtpmap:63', 'useinbandfec=1;usedtx=1\r\na=rtpmap:63'),
		);
	});

	it('leaves an SDP without Opus unchanged', () => {
		const input = sdp('v=0', 'm=audio 9 RTP/AVP 0', 'a=rtpmap:0 PCMU/8000', 'a=fmtp:0 x=1');
		expect(withOpusDtx(input)).toBe(input);
	});

	it('leaves an SDP that already sets usedtx unchanged', () => {
		for (const value of ['usedtx=1', 'usedtx=0']) {
			const input = sdp('v=0', 'm=audio 9 RTP/AVP 111', 'a=rtpmap:111 opus/48000/2', `a=fmtp:111 minptime=10;${value}`);
			expect(withOpusDtx(input)).toBe(input);
		}
	});
});
