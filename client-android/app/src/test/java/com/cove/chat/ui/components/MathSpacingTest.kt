package com.cove.chat.ui.components

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The typesetting numbers of the Android maths layout against TeX / KaTeX (The TeXbook ch. 18, KaTeX font metrics). */
class MathSpacingTest {
    private val eps = 0.0005f
    private fun classes(latex: String): List<MathClass> = parseLatex(latex)!!.map { mathClassOf(it) }
    private fun gaps(latex: String, script: Boolean = false) = MathSpacing.gaps(classes(latex), script)

    @Test fun `relations get a thick space on both sides and binary operators a medium one`() {
        // a = b + c
        val g = gaps("a=b+c")
        assertEquals(0f, g[0], eps)
        assertEquals(5f / 18f, g[1], eps) // before =
        assertEquals(5f / 18f, g[2], eps) // after =
        assertEquals(4f / 18f, g[3], eps) // before +
        assertEquals(4f / 18f, g[4], eps) // after +
    }

    @Test fun `less or equal is a relation`() {
        val g = gaps("x\\le y")
        assertEquals(5f / 18f, g[1], eps)
        assertEquals(5f / 18f, g[2], eps)
    }

    @Test fun `a minus with no left operand is a sign and takes no space`() {
        val g = gaps("-x")
        assertEquals(0f, g[1], eps)
        val h = gaps("a=-b")
        assertEquals(5f / 18f, h[2], eps) // the relation still spaces the sign
        assertEquals(0f, h[3], eps) // nothing between the sign and its operand
        val brackets = gaps("(-1)")
        assertEquals(0f, brackets[1], eps)
    }

    @Test fun `a binary operator before a relation or a closing bracket is ordinary`() {
        val g = gaps("a+=b")
        assertEquals(0f, g[1], eps)
    }

    @Test fun `function names and big operators take a thin space`() {
        val g = gaps("\\sin x")
        assertEquals(3f / 18f, g[1], eps)
        assertEquals(3f / 18f, gaps("2\\sin x")[1], eps)
        assertEquals(3f / 18f, gaps("\\sum x")[1], eps)
        assertEquals(3f / 18f, gaps("\\sum_{i=1}^n x")[1], eps) // the class of a scripted operator is the operator's
    }

    @Test fun `punctuation is followed by a thin space but not preceded`() {
        val g = gaps("a,b")
        assertEquals(0f, g[1], eps)
        assertEquals(3f / 18f, g[2], eps)
    }

    @Test fun `script size drops the conditional spaces`() {
        val g = gaps("a=b+c", script = true)
        assertTrue(g.all { it == 0f })
        assertEquals(3f / 18f, gaps("\\sin x", script = true)[1], eps) // operators keep their thin space
    }

    @Test fun `italic corrections follow the math italic font`() {
        assertEquals(0.108f, MathSpacing.italicCorrection('f'), 0.001f)
        assertEquals(0.139f, MathSpacing.italicCorrection('T'), 0.001f)
        assertEquals(0f, MathSpacing.italicCorrection('x'), 0.001f)
    }

    @Test fun `a plain superscript sits 0_363 em up in text and 0_413 em in display style`() {
        val (textUp, _) = MathSpacing.scriptShifts(100f, 70f, false, false, 0f, 0f, 0f, null)
        val (displayUp, _) = MathSpacing.scriptShifts(100f, 70f, true, false, 0f, 0f, 0f, null)
        assertEquals(36.3f, textUp, 0.1f)
        assertEquals(41.3f, displayUp, 0.1f)
    }

    @Test fun `a plain subscript drops 0_15 em, and 0_247 em next to a superscript`() {
        val (_, alone) = MathSpacing.scriptShifts(100f, 70f, false, false, 0f, 0f, null, 45f)
        assertEquals(15f, alone, 0.1f)
        val (up, down) = MathSpacing.scriptShifts(100f, 70f, false, false, 0f, 0f, 0f, 45f)
        assertTrue(down >= 24.7f - 0.1f)
        assertTrue("the two scripts stay four rule widths apart", (up - 0f) - (45f - down) >= 16f - 0.1f)
    }

    @Test fun `fraction parts sit at the TeX shifts`() {
        val (n, d) = MathSpacing.fractionShifts(100f, true, 4f, 0f, 0f)
        assertEquals(67.7f, n, 0.1f)
        assertEquals(68.6f, d, 0.1f)
        val (nt, dt) = MathSpacing.fractionShifts(100f, false, 4f, 0f, 0f)
        assertEquals(39.4f, nt, 0.1f)
        assertEquals(34.5f, dt, 0.1f)
    }

    @Test fun `a tall numerator is pushed up to keep clear of the bar`() {
        val (n, _) = MathSpacing.fractionShifts(100f, false, 4f, 30f, 0f)
        assertTrue(n >= 25f + 2f + 4f + 30f - 0.01f)
    }
}
