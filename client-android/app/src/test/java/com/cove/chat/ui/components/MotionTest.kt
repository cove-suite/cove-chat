package com.cove.chat.ui.components

import androidx.compose.animation.core.SnapSpec
import androidx.compose.animation.core.TweenSpec
import com.cove.chat.ui.theme.Motion
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MotionTest {
    @Test
    fun aMessageMovesOnlyAtTheBottomOfAChatThatIsReady() {
        assertTrue(MotionRules.messageMoves(chatPlaced = true, historyFresh = true, atBottom = true, jumping = false))
        assertFalse(MotionRules.messageMoves(chatPlaced = false, historyFresh = true, atBottom = true, jumping = false))
        assertFalse(MotionRules.messageMoves(chatPlaced = true, historyFresh = false, atBottom = true, jumping = false))
        assertFalse(MotionRules.messageMoves(chatPlaced = true, historyFresh = true, atBottom = false, jumping = false))
        assertFalse(MotionRules.messageMoves(chatPlaced = true, historyFresh = true, atBottom = true, jumping = true))
    }

    @Test
    fun chatRowsGlideOnlyWhenOneRowMoves() {
        val list = listOf("a", "b", "c", "d")
        assertEquals("c", MotionRules.movedRow(list, listOf("c", "a", "b", "d")))
        assertEquals("a", MotionRules.movedRow(list, listOf("b", "c", "d", "a")))
        assertEquals("e", MotionRules.movedRow(list, listOf("e", "a", "b", "c", "d")))
        assertEquals("b", MotionRules.movedRow(list, listOf("a", "c", "d")))
        assertNull(MotionRules.movedRow(list, list))
        assertNull(MotionRules.movedRow(emptyList(), list))
        assertNull(MotionRules.movedRow(list, listOf("d", "c", "b", "a")))
    }

    @Test
    fun aListThatJustAppearedStaysStill() {
        assertFalse(MotionRules.settled(0))
        assertTrue(MotionRules.settled(MotionRules.SETTLE_MS))
    }

    @Test
    fun removeAnimationsStopsMovementAndShortensFades() {
        assertTrue(Motion.reduced(0f))
        assertFalse(Motion.reduced(1f))
        assertFalse(Motion.reduced(0.5f))
        assertTrue(Motion.move<Float>(reduced = true) is SnapSpec)
        assertEquals(Motion.MEDIUM, (Motion.move<Float>(reduced = false) as TweenSpec).durationMillis)
        assertEquals(Motion.QUICK, Motion.fadeMs(reduced = true, Motion.MEDIUM))
        assertEquals(Motion.MEDIUM, Motion.fadeMs(reduced = false, Motion.MEDIUM))
    }

    @Test
    fun theDialogWindowAnimationKeepsToTheSameValues() {
        fun durations(name: String) = Regex("""duration="(\d+)"""").findAll(File("src/main/res/anim/$name.xml").readText()).map { it.groupValues[1].toInt() }.toList()
        assertEquals(listOf(Motion.DIM, Motion.MEDIUM, Motion.MEDIUM), durations("cove_dialog_enter"))
        assertEquals(listOf(Motion.DIALOG_CLOSE, Motion.DIALOG_CLOSE), durations("cove_dialog_exit"))
        val curve = File("src/main/res/interpolator/cove_out.xml").readText()
        val points = Regex("""control[XY][12]="([\d.]+)"""").findAll(curve).map { it.groupValues[1].toFloat() }.toList()
        assertEquals(listOf(0.22f, 1f, 0.36f, 1f), points)
    }
}
