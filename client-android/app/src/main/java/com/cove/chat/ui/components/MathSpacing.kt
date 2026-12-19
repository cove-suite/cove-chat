package com.cove.chat.ui.components

import kotlin.math.max

/**
 * The typesetting rules of [MathLayout] that need no screen: TeX's atom classes and the spacing table between them,
 * the italic corrections of the math-italic font, and the script and fraction shifts. Pure, so the numbers are unit
 * tested against TeX (the web client's KaTeX uses the same constants). All distances are in em of the current size.
 */
internal enum class MathClass { ORD, OP, BIN, REL, OPEN, CLOSE, PUNCT, INNER }

internal object MathSpacing {
    const val THIN = 3f / 18f
    const val MEDIUM = 4f / 18f
    const val THICK = 5f / 18f

    /** Height of the math axis (the middle of a minus sign, where fraction bars sit). */
    const val AXIS = 0.25f
    const val X_HEIGHT = 0.431f
    const val RULE = 0.04f

    private val RELATIONS = "=<>≤≥≠≈≡∼≃≅∝≪≫→←↔⇒⇐⇔⟹⟺↦∈∉∋⊂⊆⊃⊇∣∥⊥:".toSet()
    private val BINARY = "+−±∓×÷⋅∗⋆∘•⊕⊗∪∩∖∧∨".toSet()
    private val OPENING = "([⟨⌊⌈{".toSet()
    private val CLOSING = ")]⟩⌋⌉}!".toSet()

    /** The class of a lone operator or symbol character. */
    fun classOfSymbol(ch: String): MathClass = when {
        ch == "," || ch == ";" -> MathClass.PUNCT
        ch == "mod" -> MathClass.BIN
        ch.length != 1 -> MathClass.ORD
        ch[0] in RELATIONS -> MathClass.REL
        ch[0] in BINARY -> MathClass.BIN
        ch[0] in OPENING -> MathClass.OPEN
        ch[0] in CLOSING -> MathClass.CLOSE
        else -> MathClass.ORD
    }

    /**
     * The gap before each atom, in em, from TeX's table (The TeXbook, ch. 18). A binary operator that has no left
     * operand (the start of the row, or after another operator, relation, opening or punctuation) or no right operand
     * (before a relation, closing or punctuation) is an ordinary symbol, so "-x" and "(a+)" get no operator spacing.
     * In script size only the unconditional thin spaces around operators remain.
     */
    fun gaps(input: List<MathClass>, script: Boolean): FloatArray {
        val c = input.toMutableList()
        for (i in c.indices) {
            if (c[i] != MathClass.BIN) continue
            val prev = c.getOrNull(i - 1)
            val next = c.getOrNull(i + 1)
            val noLeft = prev == null || prev in setOf(MathClass.BIN, MathClass.OP, MathClass.REL, MathClass.OPEN, MathClass.PUNCT)
            val noRight = next == null || next in setOf(MathClass.REL, MathClass.CLOSE, MathClass.PUNCT)
            if (noLeft || noRight) c[i] = MathClass.ORD
        }
        val out = FloatArray(c.size)
        for (i in 1 until c.size) out[i] = space(c[i - 1], c[i], script)
        return out
    }

    // 0 none, 1 thin, 2 medium, 3 thick; a negative number is a conditional space (dropped in script size).
    // Rows: left atom. Columns: ORD OP BIN REL OPEN CLOSE PUNCT INNER.
    private val TABLE = arrayOf(
        intArrayOf(0, 1, -2, -3, 0, 0, 0, -1),
        intArrayOf(1, 1, 0, -3, 0, 0, 0, -1),
        intArrayOf(-2, -2, 0, 0, -2, 0, 0, -2),
        intArrayOf(-3, -3, 0, 0, -3, 0, 0, -3),
        intArrayOf(0, 0, 0, 0, 0, 0, 0, 0),
        intArrayOf(0, 1, -2, -3, 0, 0, 0, -1),
        intArrayOf(-1, -1, 0, -1, -1, -1, -1, -1),
        intArrayOf(-1, 1, -2, -3, -1, 0, -1, -1),
    )

    fun space(left: MathClass, right: MathClass, script: Boolean): Float {
        val v = TABLE[left.ordinal][right.ordinal]
        if (v < 0 && script) return 0f
        return when (kotlin.math.abs(v)) {
            1 -> THIN
            2 -> MEDIUM
            3 -> THICK
            else -> 0f
        }
    }

    /** Italic correction (em) of a math-italic letter: how far its slanted top overhangs its advance width. */
    fun italicCorrection(ch: Char): Float = when (ch) {
        'f' -> 0.108f; 'g', 'q', 'v', 'y' -> 0.036f; 'j' -> 0.057f; 'k' -> 0.031f; 'l' -> 0.020f
        'r' -> 0.028f; 'w' -> 0.027f; 'z' -> 0.044f
        'B' -> 0.050f; 'C', 'K', 'Z' -> 0.072f; 'D', 'O' -> 0.028f; 'E', 'S' -> 0.058f; 'F', 'P', 'T', 'W' -> 0.139f
        'H' -> 0.081f; 'I', 'X' -> 0.078f; 'J' -> 0.096f; 'M', 'N', 'U' -> 0.109f; 'V', 'Y' -> 0.222f; 'R' -> 0.008f
        else -> 0f
    }

    /**
     * Vertical shifts of a script, in em of the base size ([size]) with the script at [scriptSize], from TeX rule 18a-f.
     * A single-character base takes no drop from its own height. [baseAsc] and [baseDesc] are the ink extents of a
     * compound base; [supDesc] and [subAsc] the ink extents of the scripts. Returns (raise of the superscript, drop of
     * the subscript), both measured away from the baseline and positive.
     */
    fun scriptShifts(
        size: Float, scriptSize: Float, display: Boolean, compoundBase: Boolean,
        baseAsc: Float, baseDesc: Float, supDesc: Float?, subAsc: Float?
    ): Pair<Float, Float> {
        val supMin = (if (display) 0.413f else 0.363f) * size
        var u = if (compoundBase) baseAsc - 0.386f * scriptSize else 0f
        var v = if (compoundBase) baseDesc + 0.05f * scriptSize else 0f
        if (supDesc != null) {
            u = max(u, supMin)
            u = max(u, supDesc + 0.25f * X_HEIGHT * size)
            if (subAsc == null) return u to 0f
            v = max(v, 0.247f * size)
            // Keep the two scripts four rule widths apart.
            val gap = (u - supDesc) - (subAsc - v)
            val need = 4 * RULE * size
            if (gap < need) {
                v += need - gap
                val psi = 0.8f * X_HEIGHT * size - (u - supDesc)
                if (psi > 0) { u += psi; v -= psi }
            }
            return u to v
        }
        v = max(v, 0.15f * size)
        v = max(v, subAsc!! - 0.8f * X_HEIGHT * size)
        return 0f to v
    }

    /** Fraction numerator raise and denominator drop from the baseline, in em, for display or text style. */
    fun fractionShifts(size: Float, display: Boolean, bar: Float, numInkDesc: Float, denInkAsc: Float): Pair<Float, Float> {
        val clearance = if (display) 3 * bar else bar
        var num = (if (display) 0.677f else 0.394f) * size
        var den = (if (display) 0.686f else 0.345f) * size
        num = max(num, AXIS * size + bar / 2 + clearance + numInkDesc)
        den = max(den, -AXIS * size + bar / 2 + clearance + denInkAsc)
        return num to den
    }
}
