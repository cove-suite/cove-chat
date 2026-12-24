package com.cove.chat.ui.components

/*
 * The moving dust over hidden text, the Android port of client-web `lib/spoiler-dust.ts`: keep the numbers in step.
 * Fine particles in the text's own colour drift and twinkle inside each line of the covered text; on a tap they
 * scatter away from that point while the words appear, nearest first.
 */

import android.graphics.Bitmap
import android.graphics.Paint
import android.view.Choreographer
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.toRect
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.ContentDrawScope
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.node.DrawModifierNode
import androidx.compose.ui.node.GlobalPositionAwareModifierNode
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.node.invalidateDraw
import androidx.compose.ui.text.TextLayoutResult
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.random.Random

/** Marks the stretch of a message's text that is hidden (the annotation's range is what gets covered). */
internal const val HIDDEN_TAG = "cove:hidden"

/**
 * The boxes [ranges] take up on screen, one or more per line: wrapped lines and mixed right-to-left and left-to-right
 * text are each covered exactly, never the gap between them.
 */
internal fun hiddenRects(layout: TextLayoutResult, ranges: List<IntRange>): List<Rect> {
    val text = layout.layoutInput.text.text
    val byLine = sortedMapOf<Int, MutableList<Pair<Float, Float>>>()
    for (range in ranges) for (i in range) {
        if (i !in text.indices || text[i] == '\n') continue
        val box = layout.getBoundingBox(i)
        if (box.width > 0f) byLine.getOrPut(layout.getLineForOffset(i)) { mutableListOf() }.add(box.left to box.right)
    }
    return byLine.flatMap { (line, spans) ->
        mergeSpans(spans).map { (left, right) -> Rect(left, layout.getLineTop(line), right, layout.getLineBottom(line)) }
    }
}

/** Joins boxes that overlap or touch (within a pixel). */
internal fun mergeSpans(spans: List<Pair<Float, Float>>): List<Pair<Float, Float>> {
    val out = ArrayList<Pair<Float, Float>>()
    for (s in spans.sortedBy { it.first }) {
        val last = out.lastOrNull()
        if (last != null && s.first <= last.second + 1f) out[out.lastIndex] = last.first to maxOf(last.second, s.second)
        else out.add(s)
    }
    return out
}

// All distances are in dp, all times in seconds.
/** One particle per this many square dp, up to [MAX_DOTS] for one text. */
private const val AREA_PER_DOT = 3f
internal const val MAX_DOTS = 5000
/** How fast the reveal spreads from the tapped point. */
private const val SPREAD = 700f
private const val SPREAD_MAX = 0.42f
private const val SCATTER = 0.52f
private const val WORD = 0.26f
internal const val REVEAL_SECONDS = SPREAD_MAX + SCATTER
private const val FRAME_NANOS = 1_000_000_000L / 40
private val TONES = floatArrayOf(0.35f, 0.65f, 1f)
private const val LEVELS = 6
private val SIZES = floatArrayOf(0.82f, 1.05f, 1.28f)

/** The strips the dust lives in, as x, y, width, height in dp: the letters' height (80 %) of each covered box. */
internal fun dustStrips(boxes: List<Rect>, density: Float): FloatArray {
    val out = FloatArray(boxes.size * 4)
    boxes.forEachIndexed { i, b ->
        out[i * 4] = b.left / density
        out[i * 4 + 1] = (b.top + b.height * 0.1f) / density
        out[i * 4 + 2] = b.width / density
        out[i * 4 + 3] = b.height * 0.8f / density
    }
    return out
}

internal fun dustCount(area: Float): Int = minOf(MAX_DOTS, ceil(area / AREA_PER_DOT).toInt())

/** How much of the text shows [t] seconds after the tap, [distance] dp away from it. */
internal fun revealAlpha(distance: Float, t: Float): Float = ((t - minOf(distance / SPREAD, SPREAD_MAX)) / WORD).coerceIn(0f, 1f)

/** Width of the repeating tile of dust, in dp. */
internal const val TILE_WIDTH = 128f

/**
 * Particles in dp. A resting cover does not have its own: all of them show one tile ([tile]), drawn once a frame and
 * repeated along their strips. Only a text being uncovered gets particles of its own ([lift]), taken from where the
 * tile had them, to scatter.
 */
internal class DustField(val count: Int) {
    val x = FloatArray(count)
    val y = FloatArray(count)
    val size = FloatArray(count)
    private val vx = FloatArray(count)
    private val vy = FloatArray(count)
    private val age = FloatArray(count)
    private val life = FloatArray(count)
    private val tone = IntArray(count)
    /** 0 in place, 1 gone: how far a particle has scattered. */
    private val gone = FloatArray(count)

    // For drawing, filled by [batch]; a particle over the tile's seam takes two places.
    private val bucket = IntArray(count)
    val points = FloatArray(count * 4)
    val starts = IntArray(LEVELS * SIZES.size + 1)

    private var width = 0f
    private var height = 0f
    private var random: Random = Random.Default

    private fun between(a: Float, b: Float) = a + random.nextFloat() * (b - a)

    private fun spawn(i: Int, progress: Float) {
        val angle = between(0f, (PI * 2).toFloat())
        val speed = between(3f, 11f)
        size[i] = between(0.7f, 1.4f)
        x[i] = random.nextFloat() * width
        y[i] = random.nextFloat() * maxOf(0f, height - size[i])
        vx[i] = cos(angle) * speed
        vy[i] = sin(angle) * speed
        life[i] = between(0.7f, 2f)
        age[i] = progress * life[i]
        tone[i] = random.nextInt(TONES.size)
    }

    /** The tile's drift: out on one side is in on the other, and it turns back at the top and bottom. */
    fun drift(dt: Float) {
        for (i in 0 until count) {
            age[i] += dt
            if (age[i] >= life[i]) spawn(i, 0f)
            x[i] += vx[i] * dt
            y[i] += vy[i] * dt
            if (x[i] < 0f) x[i] += width else if (x[i] >= width) x[i] -= width
            val bottom = maxOf(0f, height - size[i])
            if (y[i] < 0f) { y[i] = 0f; vy[i] = abs(vy[i]) } else if (y[i] > bottom) { y[i] = bottom; vy[i] = -abs(vy[i]) }
        }
    }

    /** Fly outward from the tapped point, [t] seconds after the tap; the nearest start first. */
    fun scatter(dt: Float, t: Float, originX: Float, originY: Float) {
        for (i in 0 until count) {
            val dx = x[i] - originX
            val dy = y[i] - originY
            val far = hypot(dx, dy).let { if (it == 0f) 1f else it }
            val since = t - minOf(far / SPREAD, SPREAD_MAX)
            if (since <= 0f) continue
            val g = minOf(since / SCATTER, 1f)
            gone[i] = g
            val push = 95f * (1 - g) * (1 - g) * dt
            x[i] += dx / far * push + vx[i] * 3 * dt
            y[i] += dy / far * push + vy[i] * 3 * dt
        }
    }

    /** Strength of particle [i]; with [still] dust does not twinkle. */
    fun alpha(i: Int, still: Boolean): Float =
        TONES[tone[i]] * (if (still) 0.8f else sin((PI * age[i] / life[i]).toFloat())) * (1 - gone[i])

    /**
     * Sorts the visible particles by strength and size into [points] (centres, times [scale]), so they are drawn in a
     * few batches: batch `b` is the points from `starts[b]` to `starts[b + 1]`. With [seam] (the tile) a particle over
     * the right edge is also put at the left. Returns how many points there are.
     */
    fun batch(scale: Float, still: Boolean, seam: Boolean = false): Int {
        starts.fill(0)
        for (i in 0 until count) {
            val a = alpha(i, still)
            if (a < 0.04f) { bucket[i] = -1; continue }
            val level = minOf(LEVELS - 1, (a * LEVELS).toInt())
            val big = if (size[i] < 0.93f) 0 else if (size[i] < 1.17f) 1 else 2
            bucket[i] = level * SIZES.size + big
            starts[bucket[i]] += if (seam && x[i] + size[i] > width) 2 else 1
        }
        // Counts become the end of each batch; filling backwards leaves each at its start.
        for (b in 1 until starts.size) starts[b] += starts[b - 1]
        val total = starts[starts.size - 1]
        for (i in 0 until count) {
            val b = bucket[i]
            if (b < 0) continue
            var at = --starts[b]
            points[at * 2] = (x[i] + size[i] / 2) * scale
            points[at * 2 + 1] = (y[i] + size[i] / 2) * scale
            if (seam && x[i] + size[i] > width) {
                at = --starts[b]
                points[at * 2] = (x[i] - width + size[i] / 2) * scale
                points[at * 2 + 1] = (y[i] + size[i] / 2) * scale
            }
        }
        return total
    }

    companion object {
        /** One repeat of the dust for strips [height] dp high. */
        fun tile(height: Float, random: Random = Random.Default): DustField =
            DustField(dustCount(TILE_WIDTH * height)).also { f ->
                f.width = TILE_WIDTH
                f.height = height
                f.random = random
                for (i in 0 until f.count) f.spawn(i, random.nextFloat())
            }

        /**
         * The particles a text shows right now, to be scattered: strip `s` (x, y, width, height in [strips]) shows
         * `tiles[s]` repeated, starting [offsets]`[s]` dp into it.
         */
        fun lift(strips: FloatArray, tiles: List<DustField>, offsets: FloatArray): DustField {
            fun each(take: (tile: DustField, i: Int, x: Float, y: Float) -> Unit) {
                for (s in tiles.indices) {
                    val tile = tiles[s]
                    var from = -offsets[s]
                    while (from < strips[s * 4 + 2]) {
                        for (i in 0 until tile.count) {
                            val at = from + tile.x[i]
                            if (at >= 0f && at < strips[s * 4 + 2]) take(tile, i, strips[s * 4] + at, strips[s * 4 + 1] + tile.y[i])
                        }
                        from += TILE_WIDTH
                    }
                }
            }
            var all = 0
            each { _, _, _, _ -> all++ }
            val out = DustField(minOf(all, MAX_DOTS))
            var seen = 0
            var n = 0
            each { tile, i, x, y ->
                // Over the limit they are thinned evenly.
                if (n < out.count && seen++.toLong() * out.count / all >= n) {
                    out.x[n] = x; out.y[n] = y; out.size[n] = tile.size[i]
                    out.vx[n] = tile.vx[i]; out.vy[n] = tile.vy[i]
                    out.age[n] = tile.age[i]; out.life[n] = tile.life[i]; out.tone[n] = tile.tone[i]
                    n++
                }
            }
            return out
        }
    }
}

/** Draws [field]'s batches as squares in [paint]'s colour, [density] pixels to a dp. */
private fun drawBatches(canvas: android.graphics.Canvas, field: DustField, paint: Paint, strength: Float, density: Float) {
    for (b in 0 until field.starts.size - 1) {
        val from = field.starts[b]
        val to = field.starts[b + 1]
        if (to == from) continue
        paint.alpha = (strength * 255 * (b / SIZES.size + 1) / LEVELS).toInt()
        paint.strokeWidth = SIZES[b % SIZES.size] * density
        canvas.drawPoints(field.points, from * 2, (to - from) * 2, paint)
    }
}

private fun dotPaint() = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.BUTT }

/** The one picture of the tile, shared by every resting cover of this strip height; only its alpha is used. */
private class DustTile(heightPx: Int, density: Float, private val still: Boolean) {
    val widthPx = (TILE_WIDTH * density).roundToInt()
    private val scale = widthPx / TILE_WIDTH
    val field = DustField.tile(heightPx / scale)
    val bitmap: Bitmap = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ALPHA_8)
    private val canvas = android.graphics.Canvas(bitmap)
    private val paint = dotPaint()
    private var frame = 0L

    init { render() }

    fun advance(now: Long, dt: Float) {
        if (still || frame == now) return
        frame = now
        field.drift(dt)
        render()
    }

    private fun render() {
        bitmap.eraseColor(0)
        field.batch(scale, still, seam = true)
        drawBatches(canvas, field, paint, 1f, scale)
    }
}

private object DustTiles {
    private val tiles = HashMap<Triple<Int, Float, Boolean>, DustTile>()

    fun get(heightPx: Int, density: Float, still: Boolean): DustTile {
        // A text size or two per chat; anything more is an old setting.
        if (tiles.size > 8) tiles.clear()
        return tiles.getOrPut(Triple(heightPx, density, still)) { DustTile(heightPx, density, still) }
    }
}

/** A tap on the cover: when it happened ([System.nanoTime]) and where, in root coordinates. */
internal data class DustReveal(val startNanos: Long, val origin: Offset)

/** One clock for all the dust on screen, about 40 frames a second; it stops when nothing needs it. */
private object DustClock : Choreographer.FrameCallback {
    private val nodes = ArrayList<DustNode>()
    private var last = 0L
    private var posted = false

    fun add(node: DustNode) {
        if (node !in nodes) nodes.add(node)
        if (!posted) { posted = true; last = System.nanoTime(); Choreographer.getInstance().postFrameCallback(this) }
    }

    fun remove(node: DustNode) { nodes.remove(node) }

    override fun doFrame(now: Long) {
        if (nodes.isEmpty()) { posted = false; return }
        // A little early counts, or a 60 Hz screen would drop to every third frame.
        if (now - last >= FRAME_NANOS - 2_000_000) {
            val dt = minOf((now - last) / 1e9f, 0.06f)
            last = now
            // Backwards: a finished node takes itself out.
            for (i in nodes.indices.reversed()) nodes[i].tick(now, dt)
        }
        Choreographer.getInstance().postFrameCallback(this)
    }
}

private data class DustElement(
    val layout: () -> TextLayoutResult?,
    val ranges: List<IntRange>,
    val color: Color,
    val reveal: DustReveal?,
    val still: Boolean,
    val running: Boolean,
    val onDone: () -> Unit
) : ModifierNodeElement<DustNode>() {
    override fun create() = DustNode(this)
    override fun update(node: DustNode) { node.el = this; node.sync(); node.invalidateDraw() }
}

private class DustNode(var el: DustElement) : Modifier.Node(), DrawModifierNode, GlobalPositionAwareModifierNode {
    private var onScreen = false
    private var rootPosition = Offset.Zero
    private var laidOut: TextLayoutResult? = null
    private var laidRanges: List<IntRange> = emptyList()
    private var laidStill = false
    private var scale = 1f
    private var boxes: List<Rect> = emptyList()
    private val path = Path()
    /** Per box: the strip in dp, the tile it shows and how many pixels into the tile it starts. */
    private var strips = FloatArray(0)
    private var tiles: List<DustTile> = emptyList()
    private var offsets = IntArray(0)
    /** This text's own particles, only while it is being uncovered. */
    private var flying: DustField? = null
    private val seed = Random.nextInt(0, 1 shl 16)
    private val paint = dotPaint()
    private val layerPaint = androidx.compose.ui.graphics.Paint()

    private fun elapsed(r: DustReveal) = (System.nanoTime() - r.startNanos) / 1e9f
    private fun end() = if (el.still) WORD else REVEAL_SECONDS

    /** On the clock only while something moves and can be seen. */
    fun sync() {
        if (isAttached && el.running && onScreen && (el.reveal != null || !el.still)) DustClock.add(this) else DustClock.remove(this)
    }

    override fun onAttach() = sync()
    override fun onDetach() { DustClock.remove(this); onScreen = false; laidOut = null; boxes = emptyList(); tiles = emptyList(); flying = null }

    override fun onGloballyPositioned(coordinates: LayoutCoordinates) {
        rootPosition = coordinates.positionInRoot()
        val seen = coordinates.boundsInWindow()
        val now = seen.width > 0f && seen.height > 0f
        if (now != onScreen) { onScreen = now; sync() }
    }

    fun tick(now: Long, dt: Float) {
        val reveal = el.reveal
        if (reveal == null) for (i in tiles.indices) tiles[i].advance(now, dt)
        else {
            val t = elapsed(reveal)
            if (t >= end()) { DustClock.remove(this); el.onDone(); return }
            if (!el.still) lifted()?.scatter(dt, t, (reveal.origin.x - rootPosition.x) / scale, (reveal.origin.y - rootPosition.y) / scale)
        }
        invalidateDraw()
    }

    /** This text's particles, taken from what the tiles show at the moment of the tap. */
    private fun lifted(): DustField? {
        if (flying == null && tiles.isNotEmpty()) {
            val starts = FloatArray(offsets.size) { offsets[it] / scale }
            flying = DustField.lift(strips, tiles.map { it.field }, starts)
        }
        return flying
    }

    private fun prepare(layout: TextLayoutResult, density: Float) {
        if (layout === laidOut && el.ranges == laidRanges && el.still == laidStill && density == scale) return
        laidOut = layout
        laidRanges = el.ranges
        laidStill = el.still
        scale = density
        boxes = hiddenRects(layout, el.ranges)
        path.reset()
        boxes.forEach { path.addRect(it) }
        strips = dustStrips(boxes, density)
        tiles = boxes.map { DustTiles.get(maxOf(1, (it.height * 0.8f).roundToInt()), density, el.still) }
        // Neighbouring lines and messages start at different places, so they do not look the same.
        offsets = IntArray(boxes.size) { (seed + it * 7919) % tiles[it].widthPx }
    }

    override fun ContentDrawScope.draw() {
        // Until the text is laid out nothing of it is drawn.
        val layout = el.layout() ?: return
        prepare(layout, density)
        val canvas = drawContext.canvas
        canvas.save()
        for (i in boxes.indices) boxes[i].let { canvas.clipRect(it.left, it.top, it.right, it.bottom, ClipOp.Difference) }
        drawContent()
        canvas.restore()
        paint.color = el.color.toArgb()
        val reveal = el.reveal
        if (reveal == null) drawResting()
        else {
            drawRevealed(reveal)
            if (!el.still) lifted()?.let { dust ->
                dust.batch(density, false)
                drawIntoCanvas { drawBatches(it.nativeCanvas, dust, paint, el.color.alpha, density) }
            }
        }
    }

    /** The shared tile along each strip. */
    private fun ContentDrawScope.drawResting() {
        paint.alpha = (el.color.alpha * 255).toInt()
        drawIntoCanvas {
            val canvas = it.nativeCanvas
            for (i in boxes.indices) {
                val box = boxes[i]
                val tile = tiles[i]
                val top = box.top + box.height * 0.1f
                canvas.save()
                canvas.clipRect(box.left, top, box.right, top + tile.bitmap.height)
                var x = box.left - offsets[i]
                while (x < box.right) {
                    canvas.drawBitmap(tile.bitmap, x, top, paint)
                    x += tile.widthPx
                }
                canvas.restore()
            }
        }
    }

    /** The covered words on their way in: a circle with a soft edge growing from the tap. */
    private fun ContentDrawScope.drawRevealed(reveal: DustReveal) {
        val t = elapsed(reveal)
        if (t >= end() || (!el.still && t >= SPREAD_MAX + WORD)) {
            clipPath(path) { this@drawRevealed.drawContent() }
            return
        }
        drawIntoCanvas { it.saveLayer(size.toRect(), layerPaint) }
        clipPath(path) { this@drawRevealed.drawContent() }
        if (el.still) drawRect(Color.Black.copy(alpha = (t / WORD).coerceIn(0f, 1f)), blendMode = BlendMode.DstIn)
        else {
            val centre = reveal.origin - rootPosition
            val edge = SPREAD * minOf(t, SPREAD_MAX)
            val full = SPREAD * (t - WORD)
            val middle = Color.Black.copy(alpha = revealAlpha(0f, t))
            val outer = Color.Black.copy(alpha = revealAlpha(maxOf(edge, SPREAD * SPREAD_MAX), t))
            val radius = maxOf(edge * density, 1f)
            val brush = if (full > 0f && edge > 0f) Brush.radialGradient(
                0f to middle, minOf(full / edge, 1f) to Color.Black, 1f to outer, center = centre, radius = radius
            ) else Brush.radialGradient(0f to middle, 1f to outer, center = centre, radius = radius)
            drawRect(brush, blendMode = BlendMode.DstIn)
        }
        drawIntoCanvas { it.restore() }
    }
}

/**
 * The cover over hidden text: nothing inside [ranges] is drawn, only dust in [color]. [layout] gives null until the
 * text on screen is laid out, and then nothing at all is drawn. With [reveal] the dust scatters and the words appear,
 * after which [onDone] is called; [still] (animations removed) keeps the dust in place and only fades the words in.
 * [running] is false while the app is in the background.
 */
internal fun Modifier.spoilerDust(
    layout: () -> TextLayoutResult?,
    ranges: List<IntRange>,
    color: Color,
    reveal: DustReveal?,
    still: Boolean,
    running: Boolean,
    onDone: () -> Unit
// A layer around the dust, so a frame of it redraws nothing else, and one for the text, which is then not drawn again.
// Neither clips what flies out.
): Modifier = graphicsLayer().then(DustElement(layout, ranges, color, reveal, still, running, onDone)).graphicsLayer()
