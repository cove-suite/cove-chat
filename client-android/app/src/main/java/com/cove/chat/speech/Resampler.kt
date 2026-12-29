package com.cove.chat.speech

import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * Mono float audio from [inRate] to [outRate], fed in pieces. A windowed-sinc low-pass cuts what the new rate cannot
 * hold, so high sounds do not fold back into speech as they would if samples were just dropped.
 */
class Resampler(private val inRate: Int, private val outRate: Int = 16_000) {
    /** Cutoff as a fraction of the input rate, a little under half of the lower of the two rates. */
    private val cutoff = 0.5 * min(1.0, outRate.toDouble() / inRate) * 0.92
    private val half = ceil(ZEROS / (2 * cutoff)).toInt()
    private val table = DoubleArray(half * STEPS + 2) { i ->
        val x = i.toDouble() / STEPS
        if (x > half) 0.0 else {
            val a = 2 * PI * cutoff * x
            val sinc = if (i == 0) 1.0 else sin(a) / a
            val w = PI * x / half
            2 * cutoff * sinc * (0.42 + 0.5 * cos(w) + 0.08 * cos(2 * w))
        }
    }

    private var held = FloatArray(0)
    /** Input index of `held[0]`. */
    private var start = 0L
    private var total = 0L
    private var next = 0L
    private var out = FloatArray(outRate)
    private var size = 0

    fun feed(input: FloatArray, length: Int = input.size) {
        total += length
        if (inRate == outRate) {
            for (i in 0 until length) push(input[i])
            return
        }
        val joined = FloatArray(held.size + length)
        held.copyInto(joined)
        input.copyInto(joined, held.size, 0, length)
        held = joined
        emit(flush = false)
    }

    /** Everything resampled; the object is spent afterwards. */
    fun finish(): FloatArray {
        if (inRate != outRate) emit(flush = true)
        return out.copyOf(size)
    }

    private fun emit(flush: Boolean) {
        val wanted = total * outRate / inRate
        while (next < wanted) {
            val at = next.toDouble() * inRate / outRate
            val last = at.toLong() + half
            if (!flush && last >= total) break
            var sum = 0.0
            var i = maxOf(0L, at.toLong() - half + 1)
            while (i <= last && i < total) {
                val x = Math.abs(at - i) * STEPS
                val k = x.toInt()
                if (k < half * STEPS) sum += held[(i - start).toInt()] * (table[k] + (table[k + 1] - table[k]) * (x - k))
                i++
            }
            push(sum.toFloat())
            next++
        }
        // Keep only what the next output still reaches back to.
        val keep = maxOf(start, (next.toDouble() * inRate / outRate).toLong() - half)
        val drop = min((keep - start).toInt(), held.size)
        if (drop > 0) {
            held = held.copyOfRange(drop, held.size)
            start += drop
        }
    }

    private fun push(value: Float) {
        if (size == out.size) out = out.copyOf(size * 2)
        out[size++] = value
    }

    private companion object {
        const val ZEROS = 16
        const val STEPS = 256
    }
}
