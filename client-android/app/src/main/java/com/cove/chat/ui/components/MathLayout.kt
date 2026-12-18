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

/**
 * Draws a parsed formula (see [parseLatex]) with Compose: a box layout like TeX's. Every [MBox] knows its width, the
 * height above the baseline and the depth below it, and how to draw itself with its left edge and baseline at a given
 * point. Boxes are measured once per formula and size, cached, and drawn on a Canvas, so scrolling costs nothing.
 */
class MBox(val w: Float, val asc: Float, val desc: Float, val draw: DrawScope.(x: Float, baseline: Float, color: Color) -> Unit) {
    val height: Float get() = asc + desc
}

/** What the layout needs: the text measurer, the density for sp conversion and the base size in pixels. */
class MathCtx(val measurer: TextMeasurer, val density: Density, val basePx: Float)

private val RELATIONS = "=<>≤≥≠≈≡∼≃≅∝≪≫→←↔⇒⇐⇔⟹⟺↦∈∉∋⊂⊆⊃⊇∣∥⊥".toSet()
private val BINARY = "+−±∓×÷⋅∗⋆∘•⊕⊗∪∩∖∧∨".toSet()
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
    return MBox(r.size.width.toFloat(), base, r.size.height - base) { x, b, color ->
        drawText(r, color = color, topLeft = Offset(x, b - base))
    }
}

private fun hbox(boxes: List<MBox>): MBox {
    if (boxes.size == 1) return boxes[0]
    val w = boxes.sumOf { it.w.toDouble() }.toFloat()
    val asc = boxes.maxOfOrNull { it.asc } ?: 0f
    val desc = boxes.maxOfOrNull { it.desc } ?: 0f
    return MBox(w, asc, desc) { x, b, color ->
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

private fun layoutRow(st: LayoutState, nodes: List<MathNode>, size: Float, scale: Float): MBox {
    val boxes = ArrayList<MBox>()
    val fences = ArrayList<Pair<Int, String>>()
    var prevOperand = false
    for (n in nodes) {
        if (++st.count > 6000) break
        if (n.tag == "mo" && n.attrs["fence"] == "true") {
            fences.add(boxes.size to (n.text ?: ""))
            boxes.add(spaceBox(0f)); prevOperand = false
            continue
        }
        if (n.tag == "mo") {
            val ch = n.text ?: ""
            val pad = when {
                ch.length == 1 && ch[0] in RELATIONS -> 0.28f
                ch.length == 1 && ch[0] in BINARY && prevOperand -> 0.22f
                else -> 0f
            } * size
            val after = if (ch == "," || ch == ";") 0.17f * size else 0f
            val box = layoutNode(st, n, size, scale)
            boxes.add(if (pad > 0 || after > 0) hbox(listOf(spaceBox(pad), box, spaceBox(maxOf(pad, after)))) else box)
            prevOperand = false
        } else {
            boxes.add(layoutNode(st, n, size, scale))
            prevOperand = n.tag != "mspace"
        }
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
    val s = max(size * 0.9f, size * MIN_SCALE)
    val num = layoutNode(st, kids[0], s, scale)
    val den = layoutNode(st, kids[1], s, scale)
    val bar = if (n.attrs["linethickness"] == "0") 0f else max(1f, size * 0.06f)
    val axis = size * 0.25f
    val gap = size * 0.18f
    val w = max(num.w, den.w) + size * 0.2f
    val asc = axis + bar / 2 + gap + num.height
    val desc = den.height + gap + bar / 2 - axis
    return MBox(w, asc, max(desc, 0f)) { x, b, color ->
        val ay = b - axis
        num.draw(this, x + (w - num.w) / 2, ay - bar / 2 - gap - num.desc, color)
        den.draw(this, x + (w - den.w) / 2, ay + bar / 2 + gap + den.asc, color)
        if (bar > 0) drawLine(color, Offset(x + size * 0.05f, ay), Offset(x + w - size * 0.05f, ay), strokeWidth = bar)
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
    val base = layoutNode(st, n.children[0], size, scale)
    val sub = if (n.tag == "msup") null else layoutNode(st, n.children[1], ss, s)
    val sup = when (n.tag) {
        "msup" -> layoutNode(st, n.children[1], ss, s)
        "msubsup" -> layoutNode(st, n.children[2], ss, s)
        else -> null
    }
    val gapX = size * 0.04f
    val supShift = sup?.let { max(base.asc * 0.62f, it.desc + size * 0.25f) } ?: 0f
    val subShift = sub?.let { max(base.desc + size * 0.1f, it.asc - size * 0.3f) } ?: 0f
    val sw = max(sup?.w ?: 0f, sub?.w ?: 0f)
    val asc = max(base.asc, (sup?.let { supShift + it.asc } ?: 0f))
    val desc = max(base.desc, (sub?.let { subShift + it.desc } ?: 0f))
    return MBox(base.w + gapX + sw, asc, desc) { x, b, color ->
        base.draw(this, x, b, color)
        sup?.draw(this, x + base.w + gapX, b - supShift, color)
        sub?.draw(this, x + base.w + gapX, b + subShift, color)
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
    val key = "${ctx.basePx}\u0000$latex"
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

    fun AnnotatedString.Builder.appendMath(latex: String, display: Boolean) {
        val box = if (used < MAX_FORMULAS_PER_MESSAGE) mathBox(latex, ctx) else null
        if (box == null) {
            val delim = if (display) "$$" else "$"
            withStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = codeBackground)) { append("$delim$latex$delim") }
            return
        }
        val id = "m:$latex"
        if (!content.containsKey(id)) {
            used++
            val density = ctx.density
            val wSp = with(density) { box.w.toSp() }
            val hSp = with(density) { max(box.asc, 1f).toSp() }
            content[id] = InlineTextContent(Placeholder(wSp, hSp, PlaceholderVerticalAlign.AboveBaseline)) {
                Canvas(Modifier.fillMaxSize()) { box.draw(this, 0f, size.height, color) }
            }
        }
        appendInlineContent(id, latex)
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
    val ctx = rememberMathCtx(fontSize * 1.1f)
    val box = remember(latex, ctx) { mathBox(latex, ctx) }
    if (box == null) {
        Text("$$$latex$$", fontFamily = FontFamily.Monospace, fontSize = fontSize * 0.9f, color = color, modifier = modifier)
        return
    }
    val density = LocalDensity.current
    Box(modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(vertical = 8.dp)) {
        Canvas(Modifier.size(with(density) { box.w.toDp() }, with(density) { box.height.toDp() })) {
            box.draw(this, 0f, box.asc, color)
        }
    }
}
