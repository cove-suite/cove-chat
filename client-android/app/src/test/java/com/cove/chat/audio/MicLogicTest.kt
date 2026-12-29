package com.cove.chat.audio

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MicLogicTest {
    // AudioDeviceInfo types: 15 built-in microphone, 22 USB headset, 18 telephony.
    private val inputs = listOf(MicInput(18, "Phone"), MicInput(15, "Phone"), MicInput(22, "Desk mic"))

    @Test
    fun theSavedMicrophoneIsFoundByKindAndName() {
        assertEquals(2, MicLogic.pick("22:Desk mic", inputs))
        assertEquals(1, MicLogic.pick("15", inputs))
    }

    @Test
    fun aMissingOrUnusableOneLeavesTheChoiceToAndroid() {
        assertNull(MicLogic.pick("", inputs))
        assertNull(MicLogic.pick("22:Other", inputs))
        assertNull(MicLogic.pick("18:Phone", inputs))
    }

    @Test
    fun theMeterRunsFromSilentToFull() {
        assertEquals(0, MicLogic.segments(0.0))
        assertEquals(0, MicLogic.segments(0.0005))
        assertEquals(12, MicLogic.segments(0.0316227766))
        assertEquals(MIC_METER_SEGMENTS, MicLogic.segments(1.0))
    }
}
