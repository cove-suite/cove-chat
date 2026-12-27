package com.cove.chat.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.max
import com.cove.chat.ui.theme.CoveTextStyle

/**
 * Draws a parsed formula (see [parseLatex]) with Compose: a box layout like TeX's. Every [MBox] knows its width, the
 * height above the baseline and the depth below it, and how to draw itself with its left edge and baseline at a given
 * point. Boxes are measured once per formula and size, cached, and drawn on a Canvas, so scrolling costs nothing.
 */
class MBox(
    val w: Float,
    val asc: Float,
    val desc: Float,
    /** How far the glyph ink really reaches above and below the baseline (the font's [asc] and [desc] are larger). */
    val inkAsc: Float = asc,
    val inkDesc: Float = desc,
    val draw: DrawScope.(x: Float, baseline: Float, color: Color) -> Unit,
) {
    val height: Float get() = asc + desc
}

/** What the layout needs: the text measurer, the density for sp conversion and the base size in pixels. */
class MathCtx(val measurer: TextMeasurer, val density: Density, val basePx: Float, val display: Boolean = false)

private const val SCRIPT_SCALE = 0.7f
private const val MIN_SCALE = 0.5f

private class LayoutState(val ctx: MathCtx, var count: Int = 0)

private fun emOf(width: String?, size: Float): Float = width?.removeSuffix("em")?.toFloatOrNull()?.times(size) ?: 0f

private fun textBox(st: LayoutState, text: String, size: Float, italic: Boolean, bold: Boolean, mono: Boolean, sans: Boolean): MBox {
    val style = TextStyle(
        fontSize = with(st.ctx.density) { size.toSp() },
        fontStyle = if (italic) FontStyle.Italic else FontStyle.Normal,
        fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal,
        fontFamily = if (mono) FontFamily.Monospace else if (sans) FontFamily.SansSerif else FontFamily.Serif,
    )
    val r = st.ctx.measurer.measure(AnnotatedString(text), style)
    val base = r.firstBaseline
    return MBox(r.size.width.toFloat(), base, r.size.height - base, inkAscOf(text) * size, inkDescOf(text) * size) { x, b, color ->
        drawText(r, color = color, topLeft = Offset(x, b - base))
    }
}

private const val X_HEIGHT_LETTERS = "acemnorsuvwxzαεινοπστυωϵ"
private const val FLAT_SYMBOLS = "+−=<>±∓×÷⋅∗∘•≤≥≠≈≡"

/** Rough height of a text's ink above the baseline, in em: the font box is taller than any glyph in it. */
private fun inkAscOf(text: String): Float = text.maxOfOrNull {
    when (it) {
        in X_HEIGHT_LETTERS -> 0.45f
        in FLAT_SYMBOLS -> 0.58f
        ',', ';', '.' -> 0.12f
        else -> 0.69f
    }
} ?: 0f

/** Rough depth of a text's ink below the baseline, in em. */
private fun inkDescOf(text: String): Float = text.maxOfOrNull {
    when (it) {
        in "gjpqyβγζημξρςφχψ", ',', ';' -> 0.2f
        in "()[]{}|∣" -> 0.25f
        in FLAT_SYMBOLS -> 0.08f
        else -> 0f
    }
} ?: 0f

private fun hbox(boxes: List<MBox>): MBox {
    if (boxes.size == 1) return boxes[0]
    val w = boxes.sumOf { it.w.toDouble() }.toFloat()
    val asc = boxes.maxOfOrNull { it.asc } ?: 0f
    val desc = boxes.maxOfOrNull { it.desc } ?: 0f
    return MBox(w, asc, desc, boxes.maxOfOrNull { it.inkAsc } ?: 0f, boxes.maxOfOrNull { it.inkDesc } ?: 0f) { x, b, color ->
        var cx = x
        for (box in boxes) { box.draw(this, cx, b, color); cx += box.w }
    }
}

private fun spaceBox(w: Float) = MBox(w, 0f, 0f) { _, _, _ -> }

private fun stretchyDelimiter(ch: String, asc: Float, desc: Float, size: Float): MBox {
    val h = asc + desc
    val w = size * 0.42f
    val stroke = max(1f, size * 0.07f)
    return MBox(w, asc, desc) { x, b, color ->
        val top = b - asc
        val bot = b + desc
        val mid = (top + bot) / 2
        val l = x + w * 0.2f
        val r = x + w * 0.8f
        val cx = x + w / 2
        val st = Stroke(width = stroke)
        val p = Path()
        when (ch) {
            "(" -> { p.moveTo(r, top); p.quadraticTo(l - w * 0.15f, mid, r, bot) }
            ")" -> { p.moveTo(l, top); p.quadraticTo(r + w * 0.15f, mid, l, bot) }
            "[" -> { p.moveTo(r, top); p.lineTo(l, top); p.lineTo(l, bot); p.lineTo(r, bot) }
            "]" -> { p.moveTo(l, top); p.lineTo(r, top); p.lineTo(r, bot); p.lineTo(l, bot) }
            "⌊" -> { p.moveTo(l, top); p.lineTo(l, bot); p.lineTo(r, bot) }
            "⌋" -> { p.moveTo(r, top); p.lineTo(r, bot); p.lineTo(l, bot) }
            "⌈" -> { p.moveTo(r, top); p.lineTo(l, top); p.lineTo(l, bot) }
            "⌉" -> { p.moveTo(l, top); p.lineTo(r, top); p.lineTo(r, bot) }
            "|", "∣" -> { p.moveTo(cx, top); p.lineTo(cx, bot) }
            "‖" -> { p.moveTo(cx - stroke * 1.2f, top); p.lineTo(cx - stroke * 1.2f, bot); p.moveTo(cx + stroke * 1.2f, top); p.lineTo(cx + stroke * 1.2f, bot) }
            "⟨" -> { p.moveTo(r, top); p.lineTo(l, mid); p.lineTo(r, bot) }
            "⟩" -> { p.moveTo(l, top); p.lineTo(r, mid); p.lineTo(l, bot) }
            "{" -> {
                p.moveTo(r, top); p.quadraticTo(cx, top, cx, top + h * 0.2f); p.lineTo(cx, mid - h * 0.1f)
                p.quadraticTo(cx, mid, l, mid); p.quadraticTo(cx, mid, cx, mid + h * 0.1f)
                p.lineTo(cx, bot - h * 0.2f); p.quadraticTo(cx, bot, r, bot)
            }
            "}" -> {
                p.moveTo(l, top); p.quadraticTo(cx, top, cx, top + h * 0.2f); p.lineTo(cx, mid - h * 0.1f)
                p.quadraticTo(cx, mid, r, mid); p.quadraticTo(cx, mid, cx, mid + h * 0.1f)
                p.lineTo(cx, bot - h * 0.2f); p.quadraticTo(cx, bot, l, bot)
            }
            else -> { p.moveTo(cx, top); p.lineTo(cx, bot) }
        }
        drawPath(p, color, style = st)
    }
}

/** The TeX atom class of a node: what decides the space around it (see [MathSpacing]). */
internal fun mathClassOf(n: MathNode): MathClass = when (n.tag) {
    "mo" -> if (n.attrs["largeop"] == "true") MathClass.OP else MathSpacing.classOfSymbol(n.text ?: "")
    "mi" -> {
        val t = n.text ?: ""
        // A function name such as sin or lim is an operator: "sin x" gets a thin space, "2 sin x" too.
        if (t.length > 1 && t.all { it.isLetter() }) MathClass.OP else MathClass.ORD
    }
    "msub", "msup", "msubsup", "munder", "mover", "munderover" -> n.children.firstOrNull()?.let { mathClassOf(it) } ?: MathClass.ORD
    "mfrac" -> MathClass.INNER
    "mrow", "mstyle" -> if (n.children.any { it.tag == "mo" && it.attrs["fence"] == "true" }) MathClass.INNER else MathClass.ORD
    else -> MathClass.ORD
}

private fun layoutRow(st: LayoutState, nodes: List<MathNode>, size: Float, scale: Float): MBox {
    val boxes = ArrayList<MBox>()
    val fences = ArrayList<Pair<Int, String>>()
    // TeX spacing between neighbouring atoms; fences and explicit spaces are not atoms.
    val atoms = nodes.indices.filter { i -> nodes[i].tag != "mspace" && !(nodes[i].tag == "mo" && nodes[i].attrs["fence"] == "true") }
    val gapBefore = HashMap<Int, Float>()
    val gaps = MathSpacing.gaps(atoms.map { mathClassOf(nodes[it]) }, script = scale < 1f)
    atoms.forEachIndexed { k, i -> gapBefore[i] = gaps[k] * size }
    for ((i, n) in nodes.withIndex()) {
        if (++st.count > 6000) break
        if (n.tag == "mo" && n.attrs["fence"] == "true") {
            fences.add(boxes.size to (n.text ?: ""))
            boxes.add(spaceBox(0f))
            continue
        }
        gapBefore[i]?.takeIf { it > 0f }?.let { boxes.add(spaceBox(it)) }
        boxes.add(layoutNode(st, n, size, scale))
    }
    if (fences.isEmpty()) return hbox(boxes.ifEmpty { listOf(spaceBox(0f)) })
    val inner = boxes.filterIndexed { i, _ -> fences.none { it.first == i } }
    val body = hbox(inner.ifEmpty { listOf(spaceBox(0f)) })
    val axis = size * 0.25f
    val asc = max(body.asc, axis + size * 0.5f) + size * 0.1f
    val desc = max(body.desc, size * 0.25f) + size * 0.1f
    val parts = ArrayList<MBox>()
    val leading = fences.filter { f -> boxes.take(f.first).all { it.w == 0f && it.asc == 0f } && f.second.isNotEmpty() && f.second != ")" && f.second != "]" && f.second != "}" && f.second != "⟩" && f.second != "⌋" && f.second != "⌉" }
    val trailing = fences.filter { it !in leading && it.second.isNotEmpty() }
    leading.firstOrNull()?.let { parts.add(stretchyDelimiter(it.second, asc, desc, size)) }
    parts.add(body)
    trailing.lastOrNull()?.let { parts.add(stretchyDelimiter(it.second, asc, desc, size)) }
    return hbox(parts)
}

private fun layoutNode(st: LayoutState, n: MathNode, size: Float, scale: Float): MBox {
    val kids = n.children
    return when (n.tag) {
        "mi" -> {
            val text = n.text ?: ""
            val italic = n.attrs["mathvariant"] != "normal" && text.codePointCount(0, text.length) == 1 && text.first().isLetter()
            textBox(st, text, size, italic, n.attrs["bold"] == "true", n.attrs["mono"] == "true", n.attrs["sans"] == "true")
        }
        "mn" -> textBox(st, n.text ?: "", size, false, n.attrs["bold"] == "true", n.attrs["mono"] == "true", n.attrs["sans"] == "true")
        "mtext" -> textBox(st, n.text ?: "", size, false, n.attrs["bold"] == "true", n.attrs["mono"] == "true", n.attrs["sans"] == "true")
        "mo" -> {
            val big = n.attrs["largeop"] == "true"
            val s = if (big) size * (if (n.text in setOf("∫", "∬", "∭", "∮")) 1.5f else 1.3f) else size
            val box = textBox(st, n.text ?: "", s, false, false, false, false)
            if (big) { // centre a big operator on the math axis
                val shift = size * 0.25f - (box.asc - box.desc) / 2
                MBox(box.w, box.asc + shift, max(0f, box.desc - shift)) { x, b, color -> box.draw(this, x, b - shift, color) }
            } else box
        }
        "mspace" -> spaceBox(emOf(n.attrs["width"], size))
        "mrow" -> layoutRow(st, kids, size, scale)
        "mstyle" -> layoutRow(st, kids, size, scale)
        "mfrac" -> layoutFrac(st, kids, n, size, scale)
        "msqrt" -> layoutSqrt(st, layoutRow(st, kids, size, scale), null, size)
        "mroot" -> layoutSqrt(st, layoutNode(st, kids[0], size, scale), layoutNode(st, kids[1], size * 0.6f, scale * 0.6f), size)
        "msup", "msub", "msubsup" -> layoutScripts(st, n, size, scale)
        "munder", "mover", "munderover" -> layoutLimits(st, n, size, scale)
        "mtable" -> layoutTable(st, n, size, scale)
        "mtr", "mtd" -> layoutRow(st, kids, size, scale)
        else -> layoutRow(st, kids, size, scale)
    }
}

private fun layoutFrac(st: LayoutState, kids: List<MathNode>, n: MathNode, size: Float, scale: Float): MBox {
    // TeX: display style keeps the size and sits further from the bar; text style sets both parts in script size.
    val display = st.ctx.display && scale >= 1f
    val s = if (display) size else max(size * SCRIPT_SCALE, size * MIN_SCALE)
    val sc = if (display) scale else max(scale * SCRIPT_SCALE, MIN_SCALE)
    val num = layoutNode(st, kids[0], s, sc)
    val den = layoutNode(st, kids[1], s, sc)
    val bar = if (n.attrs["linethickness"] == "0") 0f else max(1f, size * MathSpacing.RULE)
    val axis = size * MathSpacing.AXIS
    val (up, down) = MathSpacing.fractionShifts(size, display, bar, num.inkDesc, den.inkAsc)
    val pad = size * 0.056f // the null delimiter space on each side of the bar
    val w = max(num.w, den.w) + 2 * pad
    val asc = up + num.asc
    val desc = down + den.desc
    return MBox(w, max(asc, axis + bar), desc, up + num.inkAsc, down + den.inkDesc) { x, b, color ->
        num.draw(this, x + (w - num.w) / 2, b - up, color)
        den.draw(this, x + (w - den.w) / 2, b + down, color)
        if (bar > 0) drawLine(color, Offset(x + pad / 2, b - axis), Offset(x + w - pad / 2, b - axis), strokeWidth = bar)
    }
}

private fun layoutSqrt(st: LayoutState, body: MBox, index: MBox?, size: Float): MBox {
    val bar = max(1f, size * 0.06f)
    val gap = size * 0.12f
    val tick = size * 0.75f
    val idxW = index?.let { max(0f, it.w - size * 0.3f) } ?: 0f
    val asc = body.asc + gap + bar
    val desc = body.desc
    val total = asc + desc
    val w = idxW + tick + body.w + size * 0.1f
    return MBox(w, asc, desc) { x, b, color ->
        val ox = x + idxW
        val top = b - asc + bar / 2
        val bot = b + desc
        val p = Path().apply {
            moveTo(ox, b - total * 0.32f)
            lineTo(ox + tick * 0.25f, b - total * 0.36f)
            lineTo(ox + tick * 0.5f, bot)
            lineTo(ox + tick * 0.85f, top)
            lineTo(ox + w - idxW, top)
        }
        drawPath(p, color, style = Stroke(width = bar))
        body.draw(this, ox + tick, b, color)
        index?.draw(this, x, b - asc * 0.45f, color)
    }
}

private fun layoutScripts(st: LayoutState, n: MathNode, size: Float, scale: Float): MBox {
    val s = max(scale * SCRIPT_SCALE, MIN_SCALE)
    val ss = size * (s / scale)
    val baseNode = n.children[0]
    val base = layoutNode(st, baseNode, size, scale)
    val sub = if (n.tag == "msup") null else layoutNode(st, n.children[1], ss, s)
    val sup = when (n.tag) {
        "msup" -> layoutNode(st, n.children[1], ss, s)
        "msubsup" -> layoutNode(st, n.children[2], ss, s)
        else -> null
    }
    val text = baseNode.text.orEmpty()
    val single = baseNode.tag in setOf("mi", "mn", "mo", "mtext") && text.codePointCount(0, text.length) == 1 && baseNode.attrs["largeop"] != "true"
    // The slanted top of an italic letter overhangs its advance: a superscript starts after that, a subscript does not.
    val italic = single && baseNode.tag == "mi" && baseNode.attrs["mathvariant"] != "normal" && text.first().isLetter()
    val ic = if (italic) MathSpacing.italicCorrection(text.first()) * size else 0f
    val scriptSpace = size * 0.05f
    val (supShift, subShift) = MathSpacing.scriptShifts(
        size, ss, st.ctx.display && scale >= 1f, !single, base.inkAsc, base.inkDesc, sup?.inkDesc, sub?.inkAsc,
    )
    val sw = max(sup?.let { ic + it.w } ?: 0f, sub?.w ?: 0f)
    val asc = max(base.asc, (sup?.let { supShift + it.asc } ?: 0f))
    val desc = max(base.desc, (sub?.let { subShift + it.desc } ?: 0f))
    val inkAsc = max(base.inkAsc, sup?.let { supShift + it.inkAsc } ?: 0f)
    val inkDesc = max(base.inkDesc, sub?.let { subShift + it.inkDesc } ?: 0f)
    return MBox(base.w + sw + scriptSpace, asc, desc, inkAsc, inkDesc) { x, b, color ->
        base.draw(this, x, b, color)
        sup?.draw(this, x + base.w + ic, b - supShift, color)
        sub?.draw(this, x + base.w, b + subShift, color)
    }
}

private fun layoutLimits(st: LayoutState, n: MathNode, size: Float, scale: Float): MBox {
    val s = max(scale * SCRIPT_SCALE, MIN_SCALE)
    val ss = size * (s / scale)
    val baseNode = n.children[0]
    val base = layoutNode(st, baseNode, size, scale)
    val isAccent = n.attrs["accent"] == "true" || n.attrs["accentunder"] == "true"
    val under = when (n.tag) {
        "munder" -> layoutNode(st, n.children[1], if (isAccent) size else ss, if (isAccent) scale else s)
        "munderover" -> layoutNode(st, n.children[1], ss, s)
        else -> null
    }
    val over = when (n.tag) {
        "mover" -> layoutNode(st, n.children[1], if (isAccent) size else ss, if (isAccent) scale else s)
        "munderover" -> layoutNode(st, n.children[2], ss, s)
        else -> null
    }
    val gap = size * 0.08f
    val w = maxOf(base.w, under?.w ?: 0f, over?.w ?: 0f)
    val accentShrink = if (isAccent && over != null) over.height * 0.35f else 0f
    val asc = base.asc + (over?.let { it.height + gap - accentShrink } ?: 0f)
    val desc = base.desc + (under?.let { it.height + gap } ?: 0f)
    return MBox(w, asc, desc) { x, b, color ->
        base.draw(this, x + (w - base.w) / 2, b, color)
        over?.draw(this, x + (w - over.w) / 2, b - base.asc - gap - over.desc + accentShrink, color)
        under?.draw(this, x + (w - under.w) / 2, b + base.desc + gap + under.asc, color)
    }
}

private fun layoutTable(st: LayoutState, n: MathNode, size: Float, scale: Float): MBox {
    val rows = n.children.map { tr -> tr.children.map { layoutNode(st, it, size, scale) } }
    if (rows.isEmpty()) return spaceBox(0f)
    val colCount = rows.maxOf { it.size }
    val colW = FloatArray(colCount) { c -> rows.maxOf { r -> r.getOrNull(c)?.w ?: 0f } }
    val colGap = size * 1.0f
    val rowGap = size * 0.3f
    val left = n.attrs["columnalign"]?.startsWith("left") == true
    val rowAsc = rows.map { r -> max(r.maxOfOrNull { it.asc } ?: 0f, size * 0.7f) }
    val rowDesc = rows.map { r -> max(r.maxOfOrNull { it.desc } ?: 0f, size * 0.25f) }
    val totalH = rowAsc.indices.sumOf { (rowAsc[it] + rowDesc[it]).toDouble() }.toFloat() + rowGap * (rows.size - 1)
    val w = colW.sum() + colGap * (colCount - 1)
    val axis = size * 0.25f
    val asc = totalH / 2 + axis
    val desc = totalH / 2 - axis
    return MBox(w, asc, desc) { x, b, color ->
        var y = b - asc
        for ((ri, r) in rows.withIndex()) {
            val base = y + rowAsc[ri]
            var cx = x
            for (c in 0 until colCount) {
                val cell = r.getOrNull(c)
                if (cell != null) cell.draw(this, if (left) cx else cx + (colW[c] - cell.w) / 2, base, color)
                cx += colW[c] + colGap
            }
            y += rowAsc[ri] + rowDesc[ri] + rowGap
        }
    }
}

/** Lays out a parsed formula at [ctx]'s base size. [display] formulas use larger operators and spacing. */
fun layoutMath(nodes: List<MathNode>, ctx: MathCtx): MBox {
    val st = LayoutState(ctx)
    return layoutRow(st, nodes, ctx.basePx, 1f)
}

private val BOX_CACHE = LruCache<String, MBox>(500)
private val FAILED = MBox(-1f, 0f, 0f) { _, _, _ -> }

/**
 * Layout for a LaTeX source at a font size, or null when it cannot be drawn (the caller shows the source instead).
 * Cached per source and size (500 entries) so recomposition and scrolling never lay out twice.
 */
fun mathBox(latex: String, ctx: MathCtx): MBox? {
    val key = "${ctx.basePx}\u0000${ctx.display}\u0000$latex"
    BOX_CACHE.get(key)?.let { return if (it === FAILED) null else it }
    val nodes = parseLatex(latex)
    val box = nodes?.let { runCatching { layoutMath(it, ctx) }.getOrNull() }
    BOX_CACHE.put(key, box ?: FAILED)
    return box
}

/**
 * Collects the inline formulas of one message: lays each out once, registers it as inline text content and counts them
 * against [MAX_FORMULAS_PER_MESSAGE]; later ones, and those it cannot draw, are shown as their source in monospace.
 */
class MathInline(private val ctx: MathCtx, private val color: Color, private val codeBackground: Color) {
    val content = LinkedHashMap<String, InlineTextContent>()
    private var used = 0

    /** How far the body font reaches above the baseline at this size (the line's own ascent). */
    private val fontAscent: Float = runCatching {
        val r = ctx.measurer.measure("x", CoveTextStyle.copy(fontSize = with(ctx.density) { ctx.basePx.toSp() }))
        r.firstBaseline
    }.getOrDefault(ctx.basePx * 0.9f)

    fun AnnotatedString.Builder.appendMath(latex: String, display: Boolean) {
        val boxCtx = if (display && !ctx.display) MathCtx(ctx.measurer, ctx.density, ctx.basePx, display = true) else ctx
        val box = if (used < MAX_FORMULAS_PER_MESSAGE) mathBox(latex, boxCtx) else null
        if (box == null) {
            val delim = if (display) "$$" else "$"
            withStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = codeBackground)) { append("$delim$latex$delim") }
            return
        }
        val id = "m:$display:$latex"
        if (!content.containsKey(id)) {
            used++
            val density = ctx.density
            val wSp = with(density) { box.w.toSp() }
            val hSp = with(density) { max(box.inkAsc + 2f, 1f).toSp() }
            content[id] = InlineTextContent(Placeholder(wSp, hSp, PlaceholderVerticalAlign.AboveBaseline)) {
                Canvas(Modifier.fillMaxSize()) { box.draw(this, 0f, size.height, color) }
            }
            // The visible placeholder only reserves height above the baseline, so a formula that reaches below it
            // (a fraction's denominator, a sum's limits) would overlap the next line. A hair-wide, top-aligned ghost as
            // tall as ascent plus depth makes the line tall enough.
            val ghostH = with(density) { MathReserve.lineHeight(max(box.inkAsc + 2f, fontAscent), box.inkDesc + 2f).toSp() }
            content["g:$id"] = InlineTextContent(Placeholder(0.1.sp, ghostH, PlaceholderVerticalAlign.Top)) { }
        }
        appendInlineContent(id, latex)
        appendInlineContent("g:$id", "\u200B")
    }
}

/** Remembers a [MathCtx] for the given font size in sp. */
@Composable
fun rememberMathCtx(fontSize: TextUnit): MathCtx {
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val px = with(density) { (if (fontSize.isSp) fontSize else 15.sp).toPx() }
    return remember(measurer, density, px) { MathCtx(measurer, density, px) }
}

/** A display formula on its own line: centred when it fits, scrolls sideways when it is wider than the bubble. */
@Composable
fun MathBlockView(latex: String, color: Color, fontSize: TextUnit, codeBackground: Color, modifier: Modifier = Modifier) {
    val base = rememberMathCtx(fontSize * 1.1f)
    val ctx = remember(base) { MathCtx(base.measurer, base.density, base.basePx, display = true) }
    val box = remember(latex, ctx) { mathBox(latex, ctx) }
    if (box == null) {
        Text("$$$latex$$", fontFamily = FontFamily.Monospace, fontSize = fontSize * 0.9f, color = color, modifier = modifier)
        return
    }
    val density = LocalDensity.current
    // Sized to the real ink of the formula, not to the font box (which is a lot taller than the glyphs).
    val ink = remember(box, density) { measureInk(box, density) }
    val pad = MathReserve.blockPad(ink.first, ink.second)
    Box(modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(vertical = 4.dp)) {
        Canvas(Modifier.size(with(density) { box.w.toDp() }, with(density) { (ink.first + ink.second + 2 * pad).toDp() })) {
            box.draw(this, 0f, ink.first + pad, color)
        }
    }
}

/** Pure sizing rules for formulas, kept apart from drawing so they can be tested. */
object MathReserve {
    /** Height a top-aligned ghost needs so the line holds [asc] above the baseline and [desc] below it. */
    fun lineHeight(asc: Float, desc: Float): Float = max(asc, 1f) + max(desc, 0f)

    /** Breathing room around the ink of a display formula, in px. */
    fun blockPad(inkAsc: Float, inkDesc: Float): Float = ((inkAsc + inkDesc) * 0.06f).coerceIn(2f, 8f)
}

/**
 * The real extent of a box's ink as (above baseline, below baseline) in px: draws it once into a bitmap and finds the
 * first and last rows that hold paint. Falls back to the estimated ink bounds if the box is too big or drawing fails.
 */
internal fun measureInk(box: MBox, density: Density): Pair<Float, Float> = runCatching {
    val padPx = 8
    val w = Math.ceil(box.w.toDouble()).toInt() + 2 * padPx
    val up = Math.ceil(box.asc.toDouble()).toInt() + padPx
    val h = up + Math.ceil(box.desc.toDouble()).toInt() + padPx
    if (w <= 0 || h <= 0 || w > 4096 || h > 2048) return@runCatching box.inkAsc to box.inkDesc
    val bmp = androidx.compose.ui.graphics.ImageBitmap(w, h)
    val canvas = androidx.compose.ui.graphics.Canvas(bmp)
    androidx.compose.ui.graphics.drawscope.CanvasDrawScope().draw(density, androidx.compose.ui.unit.LayoutDirection.Ltr, canvas, androidx.compose.ui.geometry.Size(w.toFloat(), h.toFloat())) {
        box.draw(this, padPx.toFloat(), up.toFloat(), Color.White)
    }
    val px = IntArray(w * h)
    bmp.readPixels(px)
    var first = -1
    var last = -1
    for (y in 0 until h) {
        var any = false
        for (x in 0 until w) if ((px[y * w + x] ushr 24) > 24) { any = true; break }
        if (any) { if (first < 0) first = y; last = y }
    }
    if (first < 0) return@runCatching box.inkAsc to box.inkDesc
    (up - first).toFloat().coerceAtLeast(1f) to (last + 1 - up).toFloat().coerceAtLeast(0f)
}.getOrDefault(box.inkAsc to box.inkDesc)
