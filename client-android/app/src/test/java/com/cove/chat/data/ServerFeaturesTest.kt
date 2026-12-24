package com.cove.chat.data

import com.cove.chat.data.remote.ApiStandard
import com.cove.chat.data.remote.ServerFeatures
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerFeaturesTest {
    @Test fun theWebAddressIsForgottenOnReset() {
        val f = ServerFeatures()
        f.setWebAddress("https://chat.example.org/app-sign-in")
        assertEquals("https://chat.example.org/app-sign-in", f.webAddress.value)
        f.reset()
        assertEquals("", f.webAddress.value)
    }

    @Test fun whisperIsOnWhenListed() {
        assertTrue(ApiStandard.supportsWhisper(listOf("invite_messages", "whisper", "bots")))
    }

    @Test fun whisperIsOffWhenAServerWithACapabilityListLeavesItOut() {
        assertFalse(ApiStandard.supportsWhisper(listOf("invite_messages", "bots", "webrtc_sfu")))
    }

    @Test fun unknownCapabilitiesKeepWhisperOn() {
        assertTrue(ApiStandard.supportsWhisper(null))
        assertTrue(ApiStandard.supportsWhisper(emptyList()))
    }

    @Test fun botUploadsFollowTheCapabilityList() {
        val f = ServerFeatures()
        assertFalse(f.botUploads.value)
        f.update(listOf("bots", "bot_uploads"))
        assertTrue(f.botUploads.value)
        f.update(listOf("bots"))
        assertFalse(f.botUploads.value)
        f.update(listOf("bot_uploads"))
        f.reset()
        assertFalse(f.botUploads.value)
    }

    @Test fun sosFollowsTheCapabilityList() {
        val f = ServerFeatures()
        assertFalse(f.sos.value)
        f.update(listOf("bots", "sos"))
        assertTrue(f.sos.value)
        f.update(listOf("bots"))
        assertFalse(f.sos.value)
        f.update(listOf("sos"))
        f.reset()
        assertFalse(f.sos.value)
    }

    @Test fun featuresFollowEachHelloAndReset() {
        val f = ServerFeatures()
        assertTrue(f.whisper.value)
        assertTrue(f.update(listOf("bots")))
        assertFalse(f.whisper.value)
        assertFalse(f.update(listOf("bots", "stickers")))
        assertTrue(f.update(listOf("bots", "whisper")))
        assertTrue(f.whisper.value)
        f.update(listOf("bots"))
        f.reset()
        assertTrue(f.whisper.value)
    }

    @Test fun helloCarriesTheMapsCreditLineAndOfflineArea() {
        val f = ServerFeatures()
        val hello = kotlinx.serialization.json.Json.parseToJsonElement(
            """{"capabilities":["maps"],"maps_attribution":"Map data by Someone","maps_area_cache":true,"maps_area_radius_km":3,"maps_area_max_zoom":15}""",
        ) as kotlinx.serialization.json.JsonObject
        f.applyMapsHello(ServerFeatures.parseMapsHello(hello))
        assertEquals("Map data by Someone", f.mapsAttribution.value)
        assertEquals(ServerFeatures.MapsArea(true, 3, 15), f.mapsArea.value)

        // Maps turned off: no fields; the offline area clears, the last credit line is kept for any cached map.
        f.applyMapsHello(ServerFeatures.parseMapsHello(kotlinx.serialization.json.JsonObject(emptyMap())))
        assertEquals(ServerFeatures.MapsArea(), f.mapsArea.value)
        assertEquals("Map data by Someone", f.mapsAttribution.value)
    }
}
