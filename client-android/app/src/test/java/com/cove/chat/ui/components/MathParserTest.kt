package com.cove.chat.ui.components

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MathParserTest {
    private fun m(src: String) = parseLatex(src)?.joinToString("") { it.toDebugString() }

    @Test
    fun scriptsAndFractions() {
        assertEquals("<msup><mi>x</mi><mn>2</mn></msup>", m("x^2"))
        assertEquals("<msubsup><mi>x</mi><mi>i</mi><mn>2</mn></msubsup>", m("x_i^2"))
        assertEquals("<mfrac><mn>1</mn><mi>n</mi></mfrac>", m("\\frac{1}{n}"))
        assertEquals("<mfrac><mn>1</mn><mn>2</mn></mfrac>", m("\\frac12"))
    }

    @Test
    fun rootsGreekAndBigOperators() {
        assertEquals("<msqrt><mi>x</mi></msqrt>", m("\\sqrt{x}"))
        assertTrue(m("\\sqrt[3]{x}")!!.startsWith("<mroot>"))
        assertTrue(m("\\alpha")!!.contains("α"))
        assertTrue(m("\\sum_{i=1}^{n} i")!!.startsWith("<munderover>"))
        assertTrue(m("\\int_0^1 f(x)\\,dx")!!.startsWith("<msubsup>"))
    }

    @Test
    fun matricesAndFences() {
        val matrix = m("\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}")!!
        assertTrue(matrix.contains("<mtable") && matrix.contains("<mtr>"))
        assertEquals(2, Regex("<mtr>").findAll(matrix).count())
        assertNotNull(m("\\left( \\frac{a}{b} \\right)"))
    }

    @Test
    fun unsupportedInputFallsBack() {
        assertNull(parseLatex("\\notacommand{x}"))
        assertNull(parseLatex("{x"))
        assertNull(parseLatex("x^"))
        assertNull(parseLatex("   "))
        assertNull(parseLatex("x".repeat(MAX_MATH_LENGTH + 1)))
        assertNull(parseLatex("{".repeat(200) + "x" + "}".repeat(200)))
    }

    @Test
    fun neverThrowsOnGarbage() {
        for (s in listOf("\\", "^^", "_", "\\frac", "\\frac{1}", "\\begin{x}", "\\left", "$", "}{", "\\end{pmatrix}")) parseLatex(s)
    }
}
