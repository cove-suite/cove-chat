package com.cove.chat.rtc

import org.junit.Assert.assertEquals
import org.junit.Test

class OpusDtxTest {
    private fun sdp(vararg lines: String) = lines.joinToString("\r\n", postfix = "\r\n")

    @Test
    fun addsUsedtxToTheMicrophoneOnly() {
        val input = sdp(
            "v=0",
            "m=audio 9 UDP/TLS/RTP/SAVPF 111 63 0",
            "a=rtpmap:111 opus/48000/2",
            "a=fmtp:111 minptime=10;useinbandfec=1",
            "a=rtpmap:63 red/48000/2",
            "a=fmtp:63 111/111",
            "a=rtpmap:0 PCMU/8000",
            "m=video 9 UDP/TLS/RTP/SAVPF 96",
            "a=rtpmap:96 H264/90000",
            "a=fmtp:96 packetization-mode=1",
            "m=audio 9 UDP/TLS/RTP/SAVPF 109",
            "a=fmtp:109 useinbandfec=1",
            "a=rtpmap:109 OPUS/48000/2",
        )
        val expected = input
            .replace("useinbandfec=1\r\na=rtpmap:63", "useinbandfec=1;usedtx=1\r\na=rtpmap:63")
        assertEquals(expected, withOpusDtx(input))
    }

    @Test
    fun leavesSdpWithoutOpusUnchanged() {
        val input = sdp("v=0", "m=audio 9 RTP/AVP 0", "a=rtpmap:0 PCMU/8000", "a=fmtp:0 x=1")
        assertEquals(input, withOpusDtx(input))
    }

    @Test
    fun leavesSdpThatAlreadySetsUsedtxUnchanged() {
        for (value in listOf("usedtx=1", "usedtx=0")) {
            val input = sdp("v=0", "m=audio 9 RTP/AVP 111", "a=rtpmap:111 opus/48000/2", "a=fmtp:111 minptime=10;$value")
            assertEquals(input, withOpusDtx(input))
        }
    }
}
