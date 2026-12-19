package com.cove.chat.ui.components

import org.junit.Test
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue

class MathReserveTest {
    @Test fun lineHoldsAscentAndDepth() {
        assertEquals(30f, MathReserve.lineHeight(20f, 10f), 0.001f)
    }

    @Test fun lineNeverCollapses() {
        assertEquals(1f, MathReserve.lineHeight(0f, 0f), 0.001f)
        assertEquals(11f, MathReserve.lineHeight(1f, 10f), 0.001f)
    }

    @Test fun blockPaddingIsSmallAndBounded() {
        assertEquals(2f, MathReserve.blockPad(1f, 1f), 0.001f)
        assertEquals(8f, MathReserve.blockPad(500f, 500f), 0.001f)
        assertTrue(MathReserve.blockPad(40f, 20f) in 2f..8f)
    }
}
