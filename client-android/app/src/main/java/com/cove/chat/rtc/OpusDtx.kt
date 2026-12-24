package com.cove.chat.rtc

private val SECTION_START = Regex("(?m)^(?=m=)")
private val OPUS_RTPMAP = Regex("(?im)^a=rtpmap:(\\d+) opus/")

/**
 * Asks our own Opus encoder to stop sending during silence: `usedtx=1` (RFC 7587) on the Opus format line(s) of the
 * answer we apply to the publish connection. Only the first audio section, the microphone: shared screen audio can be
 * quiet music. Anything else, including an SDP that already sets `usedtx`, is kept.
 */
fun withOpusDtx(sdp: String): String {
    val sections = sdp.split(SECTION_START)
    val mic = sections.indexOfFirst { it.startsWith("m=audio") }
    return sections.withIndex().joinToString("") { (i, section) ->
        if (i != mic) return@joinToString section
        OPUS_RTPMAP.findAll(section).fold(section) { text, rtpmap ->
            Regex("(?m)^a=fmtp:${rtpmap.groupValues[1]} (?![^\r\n]*usedtx=)[^\r\n]*").replaceFirst(text, "$0;usedtx=1")
        }
    }
}
