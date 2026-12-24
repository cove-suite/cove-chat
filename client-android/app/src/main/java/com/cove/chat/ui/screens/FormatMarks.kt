package com.cove.chat.ui.screens

import com.cove.chat.ui.components.MdMark
import com.cove.chat.ui.components.MdSpan
import com.cove.chat.ui.components.parseInline
import com.cove.chat.ui.components.safeHref

/** The composer's text with its selection, as offsets. */
internal data class Marked(val text: String, val start: Int, val end: Int)

/** What the formatting row can switch on for the selected text, in the order of its buttons. */
internal enum class Format(val mark: MdMark?) {
    Bold(MdMark.Bold), Italic(MdMark.Italic), Underline(MdMark.Underline), Strike(MdMark.Strike),
    Hidden(MdMark.Hidden), Code(MdMark.Code), Link(MdMark.Link), Quote(null)
}

private fun spansOf(text: String): List<MdSpan> = ArrayList<MdSpan>().also { parseInline(text, spans = it) }

private fun MdSpan.isMarker(i: Int) = i in start until contentStart || i in contentEnd until end

/** Underline and hidden text cannot begin or end inside a word. */
private val WHOLE_WORDS = setOf(Format.Underline, Format.Hidden)

/** The selection without the spaces at its ends, widened to whole words where [f] needs it. */
private fun range(m: Marked, f: Format): IntRange {
    var s = minOf(m.start, m.end)
    var e = maxOf(m.start, m.end)
    while (s < e && m.text[s].isWhitespace()) s++
    while (e > s && m.text[e - 1].isWhitespace()) e--
    if (s < e && f in WHOLE_WORDS) {
        while (s > 0 && m.text[s - 1].isLetterOrDigit()) s--
        while (e < m.text.length && m.text[e].isLetterOrDigit()) e++
    }
    return s until e
}

/** The lines the selection touches, as `[start, end)`. */
private fun lineBlock(m: Marked): Pair<Int, Int> {
    val s = minOf(m.start, m.end)
    val e = maxOf(m.start, m.end)
    val from = if (s == 0) 0 else m.text.lastIndexOf('\n', s - 1) + 1
    val to = m.text.indexOf('\n', if (e > s && m.text[e - 1] == '\n') e - 1 else e)
    return from to if (to < 0) m.text.length else to
}

/** The link around the whole selection, or null. */
private fun linkAround(m: Marked, spans: List<MdSpan>): MdSpan? {
    val r = range(m, Format.Link)
    return spans.firstOrNull { it.mark == MdMark.Link && r.first >= it.start && r.last < it.end }
}

/** True when the whole selection already has [f]. */
internal fun isOn(m: Marked, f: Format): Boolean {
    if (f == Format.Quote) {
        val (from, to) = lineBlock(m)
        return m.text.substring(from, to).split('\n').all { it.startsWith(">") }
    }
    val spans = spansOf(m.text)
    if (f == Format.Link) return linkAround(m, spans) != null
    val visible = range(m, f).filter { i -> !m.text[i].isWhitespace() && spans.none { it.isMarker(i) } }
    return visible.isNotEmpty() && visible.all { i -> spans.any { it.mark == f.mark && i >= it.contentStart && i < it.contentEnd } }
}

/** [text] with stretches taken out and marks put in; [at] maps an old offset to its place in the result. */
private class Rewrite(val text: String) {
    private val removed = HashSet<Int>()
    private val inserted = HashMap<Int, String>()

    fun remove(from: Int, to: Int) { for (i in from until to) removed.add(i) }
    fun open(at: Int, s: String) { inserted[at] = inserted[at].orEmpty() + s }
    fun close(at: Int, s: String) { inserted[at] = s + inserted[at].orEmpty() }
    fun kept(i: Int) = i !in removed

    fun run(start: Int, end: Int): Marked {
        val out = StringBuilder()
        var newStart = 0
        var newEnd = 0
        for (i in 0..text.length) {
            // The selection ends before what is put in at its end, and starts after what is put in at its start.
            if (i == end) newEnd = out.length
            inserted[i]?.let { out.append(it) }
            if (i == start) newStart = out.length
            if (i < text.length && i !in removed) out.append(text[i])
        }
        return Marked(out.toString(), newStart, maxOf(newStart, newEnd))
    }
}

/** Switches [f] off when the whole selection has it, on otherwise. Links are added with [addLink]. */
internal fun toggle(m: Marked, f: Format): Marked {
    if (f == Format.Quote) return toggleQuote(m)
    val spans = spansOf(m.text)
    if (f == Format.Link) {
        val link = linkAround(m, spans) ?: return m
        val rw = Rewrite(m.text)
        rw.remove(link.start, link.contentStart)
        rw.remove(link.contentEnd, link.end)
        return rw.run(link.contentStart, link.contentEnd)
    }
    val r = range(m, f)
    if (r.isEmpty()) return m
    return if (isOn(m, f)) remove(m.text, spans, f, r.first, r.last + 1) else add(m.text, spans, f, r.first, r.last + 1)
}

private fun remove(text: String, spans: List<MdSpan>, f: Format, s: Int, e: Int): Marked {
    val rw = Rewrite(text)
    for (sp in spans.filter { it.mark == f.mark && it.contentStart < e && it.contentEnd > s }) {
        val opener = text.substring(sp.start, sp.contentStart)
        val closer = text.substring(sp.contentEnd, sp.end)
        rw.remove(sp.start, sp.contentStart)
        rw.remove(sp.contentEnd, sp.end)
        // What was marked outside the selection keeps the mark.
        fun keep(from: Int, to: Int) {
            var a = from
            var b = to
            while (a < b && text[a].isWhitespace()) a++
            while (b > a && text[b - 1].isWhitespace()) b--
            if (a < b) { rw.open(a, opener); rw.close(b, closer) }
        }
        // Marks of other kinds right at the selection's edges go with the selection, not with what is kept.
        var from = s
        var to = e
        while (from > sp.contentStart && spans.any { it.isMarker(from - 1) }) from--
        while (to < sp.contentEnd && spans.any { it.isMarker(to) }) to++
        if (from > sp.contentStart) keep(sp.contentStart, from)
        if (to < sp.contentEnd) keep(to, sp.contentEnd)
    }
    return rw.run(s, e)
}

private fun add(text: String, spans: List<MdSpan>, f: Format, from: Int, to: Int): Marked {
    var s = from
    var e = to
    // A new mark must not cut through another one: widen until it holds or sits inside each.
    do {
        val before = s to e
        for (sp in spans) {
            if (s >= sp.end || e <= sp.start) continue
            val inside = s >= sp.contentStart && e <= sp.contentEnd
            val whole = sp.mark == f.mark || sp.mark == MdMark.Code
            if (!inside || whole) { s = minOf(s, sp.start); e = maxOf(e, sp.end) }
        }
    } while (before != s to e)

    val rw = Rewrite(text)
    // The same mark inside becomes part of the new one; inside code every mark would show as typed.
    for (sp in spans) if ((sp.mark == f.mark || f == Format.Code) && sp.mark != MdMark.Link && sp.start >= s && sp.end <= e) {
        rw.remove(sp.start, sp.contentStart)
        rw.remove(sp.contentEnd, sp.end)
    }
    var first = -1
    var last = -1
    var at = s
    while (at < e) {
        val next = text.indexOf('\n', at).let { if (it < 0 || it > e) e else it }
        var a = at
        var b = next
        if (a == 0 || text[a - 1] == '\n') while (a < b && (text[a] == '>' || text[a] == ' ')) a++
        while (a < b && text[a].isWhitespace()) a++
        while (b > a && text[b - 1].isWhitespace()) b--
        if (a < b) {
            // Whether a star that stays would touch the new marks.
            val starred = listOfNotNull((a until b).firstOrNull(rw::kept), (a until b).lastOrNull(rw::kept), a - 1, b)
                .any { it in text.indices && rw.kept(it) && text[it] == '*' }
            val (open, close) = marks(f, text, a, b, starred)
            rw.open(a, open)
            rw.close(b, close)
            if (first < 0) first = a
            last = b
        }
        at = next + 1
    }
    return if (first < 0) Marked(text, from, to) else rw.run(first, last)
}

/** The characters that open and close [f] around `text[a, b)`. */
private fun marks(f: Format, text: String, a: Int, b: Int, starred: Boolean): Pair<String, String> {
    val inWord = text.getOrNull(a - 1)?.isLetterOrDigit() == true || text.getOrNull(b)?.isLetterOrDigit() == true
    val mark = when (f) {
        // `***x***` is read as plain text, so bold and italic use the underscore form around each other.
        Format.Bold -> if (starred) "__" else "**"
        Format.Italic -> if (inWord) "*" else "_"
        Format.Underline -> "++"
        Format.Strike -> "~~"
        Format.Hidden -> "||"
        Format.Code -> "`"
        Format.Link, Format.Quote -> ""
    }
    return mark to mark
}

private fun toggleQuote(m: Marked): Marked {
    val (from, to) = lineBlock(m)
    val on = isOn(m, Format.Quote)
    val rw = Rewrite(m.text)
    var at = from
    while (at <= to) {
        if (on) rw.remove(at, at + if (m.text.getOrNull(at + 1) == ' ') 2 else 1) else rw.open(at, "> ")
        val next = m.text.indexOf('\n', at)
        if (next < 0 || next >= to) break
        at = next + 1
    }
    val s = minOf(m.start, m.end)
    val e = maxOf(m.start, m.end)
    return rw.run(s, e)
}

/** The address as it goes into a link, or null when it is not an http, https or mailto one. */
internal fun linkAddress(raw: String): String? = safeHref(raw)?.replace("(", "%28")?.replace(")", "%29")

/** Makes the selection a link to [url]; unchanged when the address is not allowed or nothing is selected. */
internal fun addLink(m: Marked, url: String): Marked {
    val href = linkAddress(url) ?: return m
    val r = range(m, Format.Link)
    if (r.isEmpty()) return m
    val rw = Rewrite(m.text)
    rw.open(r.first, "[")
    rw.close(r.last + 1, "]($href)")
    return rw.run(r.first, r.last + 1)
}
