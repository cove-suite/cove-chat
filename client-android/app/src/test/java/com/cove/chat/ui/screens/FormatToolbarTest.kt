package com.cove.chat.ui.screens

import androidx.compose.ui.geometry.Rect
import org.junit.Assert.assertEquals
import org.junit.Test

class FormatToolbarTest {
    private val word = Rect(100f, 512f, 180f, 536f)

    @Test
    fun `the Cut and Copy bubble stays off the formatting bar`() {
        assertEquals(Rect(100f, 448f, 180f, 536f), bubbleArea(word, boxTop = 500f, bar = 52f, selected = true))
    }

    @Test
    fun `without a selection there is no bar to keep free`() {
        assertEquals(word, bubbleArea(word, boxTop = 500f, bar = 52f, selected = false))
    }

    @Test
    fun `a box that is not placed yet changes nothing`() {
        assertEquals(word, bubbleArea(word, boxTop = Float.MAX_VALUE, bar = 52f, selected = true))
    }
}
