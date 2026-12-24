package com.cove.chat.ui.doodles

import org.junit.Assert.assertEquals
import org.junit.Test

class DoodleSizeTest {
    @Test fun smallDrawingsAreHeldToTheirHeight() {
        assertEquals(176f, doodleWidth(200f, 100f, 176f, null), 0.01f)
        assertEquals(96f, doodleWidth(100f, 100f, 176f, 96), 0.01f)
        assertEquals(176f, doodleWidth(300f, 100f, 176f, 96), 0.01f)
    }
}
