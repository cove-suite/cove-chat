/**
 * Asks our own Opus encoder to stop sending during silence: `usedtx=1` (RFC 7587) on the Opus format line(s) of the
 * answer we apply to the publish connection. Only the first audio section, the microphone: shared screen audio can
 * be quiet music. Anything else, including an SDP that already sets `usedtx`, is kept.
 */
export function withOpusDtx(sdp: string): string {
	const sections = sdp.split(/^(?=m=)/m);
	const mic = sections.findIndex((section) => section.startsWith('m=audio'));
	return sections
		.map((section, i) => {
			if (i !== mic) return section;
			for (const [, pt] of section.matchAll(/^a=rtpmap:(\d+) opus\//gim)) {
				section = section.replace(new RegExp(`^a=fmtp:${pt} (?!.*usedtx=)[^\r\n]*`, 'm'), '$&;usedtx=1');
			}
			return section;
		})
		.join('');
}
