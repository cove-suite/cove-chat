package com.cove.chat.ui.components

import androidx.compose.ui.geometry.Rect
import kotlin.random.Random
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SpoilerDustTest {
    // Two lines of hidden text: x, y, width, height.
    private val strips = floatArrayOf(10f, 2f, 200f, 16f, 0f, 22f, 40f, 16f)

    private fun tile(height: Float = 16f) = DustField.tile(height, Random(7))

    private fun lifted(): DustField { val t = tile(); return DustField.lift(strips, listOf(t, t), floatArrayOf(30f, 100f)) }

    @Test
    fun stripsKeepToTheLettersHeight() {
        assertArrayEquals(floatArrayOf(5f, 11f, 50f, 8f), dustStrips(listOf(Rect(10f, 20f, 110f, 40f)), 2f), 0.001f)
    }

    @Test
    fun oneParticlePerThreeSquareDpUpToTheMost() {
        assertEquals((128 * 16 + 2) / 3, tile().count)
        assertEquals(MAX_DOTS, dustCount(1_000_000f))
        // A lifted text keeps the tile's density.
        val expected = (200 + 40) * 16 / 3f
        assertEquals(expected, lifted().count.toFloat(), expected * 0.15f)
        val wide = DustField.lift(floatArrayOf(0f, 0f, 2000f, 16f), listOf(tile()), floatArrayOf(0f))
        assertEquals(MAX_DOTS, wide.count)
    }

    @Test
    fun theTileRepeatsWithoutLeavingItsHeight() {
        val f = tile()
        repeat(400) {
            f.drift(0.06f)
            for (i in 0 until f.count) {
                assertTrue(f.x[i] >= 0f && f.x[i] <= TILE_WIDTH)
                assertTrue(f.y[i] >= 0f && f.y[i] + f.size[i] <= 16.001f)
            }
        }
        // What runs over the right edge is drawn at the left too, so no seam shows.
        val over = (0 until f.count).count { f.alpha(it, true) >= 0.04f && f.x[it] + f.size[it] > TILE_WIDTH }
        assertEquals(f.batch(1f, true) + over, f.batch(1f, true, seam = true))
    }

    @Test
    fun aLiftedTextShowsWhatTheTileShowed() {
        val t = tile()
        val f = DustField.lift(floatArrayOf(10f, 2f, 200f, 16f), listOf(t), floatArrayOf(30f))
        val there = (0 until t.count).flatMap { i -> listOf(-30f, 98f, 226f).map { Triple(10f + it + t.x[i], 2f + t.y[i], t.alpha(i, false)) } }
            .filter { it.first >= 10f && it.first < 210f }
        assertEquals(there.size, f.count)
        assertEquals(there.map { it.first + it.second + it.third }.sorted(), (0 until f.count).map { f.x[it] + f.y[it] + f.alpha(it, false) }.sorted())
    }

    @Test
    fun scatteringEndsWithNothingLeft() {
        val f = lifted()
        var t = 0f
        while (t < REVEAL_SECONDS) { t += 0.025f; f.scatter(0.025f, t, 60f, 10f) }
        for (i in 0 until f.count) assertEquals(0f, f.alpha(i, false), 0f)
        assertEquals(0, f.batch(1f, false))
    }

    @Test
    fun batchesHoldEveryVisibleParticle() {
        val f = tile()
        val n = f.batch(2f, true)
        assertEquals((0 until f.count).count { f.alpha(it, true) >= 0.04f }, n)
        assertEquals(n, f.starts.last())
        assertEquals(0, f.starts.first())
        assertTrue(f.starts.toList().zipWithNext().all { (a, b) -> a <= b })
    }

    @Test
    fun theNearestWordsAppearFirstAndAllInTheEnd() {
        assertTrue(revealAlpha(0f, 0.1f) > revealAlpha(100f, 0.1f))
        assertEquals(0f, revealAlpha(500f, 0.4f), 0f)
        assertEquals(1f, revealAlpha(5000f, REVEAL_SECONDS), 0f)
    }
}
