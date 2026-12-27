package com.cove.chat.ui.components

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OpticalCentreTest {
    @Test fun `the first letter with a direction decides`() {
        assertTrue(startsRightToLeft("پیام به @echo_bot"))
        assertTrue(startsRightToLeft("123 سلام"))
        assertFalse(startsRightToLeft("Message سلام"))
        assertFalse(startsRightToLeft("123"))
        assertFalse(startsRightToLeft(""))
    }

    @Test fun `Latin letters stand higher over the baseline than Persian ones`() {
        assertEquals(0.355f, baselineBelowCentre("Menu"), 0f)
        assertEquals(0.22f, baselineBelowCentre("منو"), 0f)
    }
}
