package com.cove.chat.ui.components

/**
 * A LaTeX-subset parser: a port of client-web `lib/math/parse.ts`. Keep the command tables in step. It builds a typed
 * tree with MathML element names (the web client turns the tree into `<math>`, this client lays it out with
 * [MathLayout]). Anything outside the subset makes the whole formula fail (null) and the caller shows the source in
 * monospace instead. It never throws.
 */
data class MathNode(
    val tag: String,
    val attrs: Map<String, String> = emptyMap(),
    val children: List<MathNode> = emptyList(),
    val text: String? = null,
)

/** Longest formula we try to draw, and the most formulas drawn in one message (later ones show their source). */
const val MAX_MATH_LENGTH = 2000
const val MAX_FORMULAS_PER_MESSAGE = 50
private const val MAX_MATH_DEPTH = 24
private const val MAX_MATH_NODES = 4000

private class MathError(why: String) : Exception(why)

private fun fail(why: String): Nothing = throw MathError(why)

private val GREEK = mapOf(
    "alpha" to "α", "beta" to "β", "gamma" to "γ", "delta" to "δ", "epsilon" to "ϵ", "varepsilon" to "ε", "zeta" to "ζ", "eta" to "η",
    "theta" to "θ", "vartheta" to "ϑ", "iota" to "ι", "kappa" to "κ", "lambda" to "λ", "mu" to "μ", "nu" to "ν", "xi" to "ξ",
    "omicron" to "ο", "pi" to "π", "varpi" to "ϖ", "rho" to "ρ", "varrho" to "ϱ", "sigma" to "σ", "varsigma" to "ς", "tau" to "τ",
    "upsilon" to "υ", "phi" to "ϕ", "varphi" to "φ", "chi" to "χ", "psi" to "ψ", "omega" to "ω",
)
private val GREEK_UPPER = mapOf(
    "Gamma" to "Γ", "Delta" to "Δ", "Theta" to "Θ", "Lambda" to "Λ", "Xi" to "Ξ", "Pi" to "Π", "Sigma" to "Σ", "Upsilon" to "Υ",
    "Phi" to "Φ", "Psi" to "Ψ", "Omega" to "Ω",
)
private val SYMBOLS = mapOf(
    "pm" to "±", "mp" to "∓", "times" to "×", "div" to "÷", "cdot" to "⋅", "ast" to "∗", "star" to "⋆", "circ" to "∘", "bullet" to "•",
    "oplus" to "⊕", "otimes" to "⊗", "le" to "≤", "leq" to "≤", "ge" to "≥", "geq" to "≥", "ne" to "≠", "neq" to "≠", "approx" to "≈",
    "equiv" to "≡", "sim" to "∼", "simeq" to "≃", "cong" to "≅", "propto" to "∝", "ll" to "≪", "gg" to "≫", "lt" to "<", "gt" to ">",
    "mid" to "∣", "parallel" to "∥", "perp" to "⊥", "angle" to "∠", "to" to "→", "rightarrow" to "→", "leftarrow" to "←", "gets" to "←",
    "leftrightarrow" to "↔", "Rightarrow" to "⇒", "Leftarrow" to "⇐", "Leftrightarrow" to "⇔", "implies" to "⟹", "iff" to "⟺",
    "mapsto" to "↦", "uparrow" to "↑", "downarrow" to "↓", "in" to "∈", "notin" to "∉", "ni" to "∋", "subset" to "⊂", "subseteq" to "⊆",
    "supset" to "⊃", "supseteq" to "⊇", "cup" to "∪", "cap" to "∩", "setminus" to "∖", "forall" to "∀", "exists" to "∃", "neg" to "¬",
    "lnot" to "¬", "land" to "∧", "wedge" to "∧", "lor" to "∨", "vee" to "∨", "partial" to "∂", "nabla" to "∇", "prime" to "′",
    "ldots" to "…", "dots" to "…", "cdots" to "⋯", "vdots" to "⋮", "ddots" to "⋱", "therefore" to "∴", "because" to "∵",
    "lbrace" to "{", "rbrace" to "}", "langle" to "⟨", "rangle" to "⟩", "lfloor" to "⌊", "rfloor" to "⌋", "lceil" to "⌈", "rceil" to "⌉",
    "vert" to "|", "Vert" to "‖", "colon" to ":", "degree" to "°",
)
private val SYMBOL_IDENTS = mapOf("infty" to "∞", "emptyset" to "∅", "varnothing" to "∅", "hbar" to "ℏ", "ell" to "ℓ", "aleph" to "ℵ", "Re" to "ℜ", "Im" to "ℑ")
private val ESCAPES = mapOf("{" to "{", "}" to "}", "%" to "%", "&" to "&", "#" to "#", "_" to "_", "$" to "$", "|" to "‖")

private class BigOp(val ch: String, val limits: Boolean)

private val BIG_OPS = mapOf(
    "sum" to BigOp("∑", true), "prod" to BigOp("∏", true), "coprod" to BigOp("∐", true), "bigcup" to BigOp("⋃", true),
    "bigcap" to BigOp("⋂", true), "bigoplus" to BigOp("⨁", true), "bigotimes" to BigOp("⨂", true),
    "int" to BigOp("∫", false), "iint" to BigOp("∬", false), "iiint" to BigOp("∭", false), "oint" to BigOp("∮", false),
)
private val FUNCTIONS = mapOf(
    "sin" to false, "cos" to false, "tan" to false, "cot" to false, "sec" to false, "csc" to false, "arcsin" to false, "arccos" to false,
    "arctan" to false, "sinh" to false, "cosh" to false, "tanh" to false, "log" to false, "ln" to false, "lg" to false, "exp" to false,
    "det" to false, "dim" to false, "deg" to false, "ker" to false, "hom" to false, "arg" to false, "gcd" to true, "lim" to true,
    "limsup" to true, "liminf" to true, "max" to true, "min" to true, "sup" to true, "inf" to true, "Pr" to true,
)
private class Accent(val ch: String, val under: Boolean = false)

private val ACCENTS = mapOf(
    "hat" to Accent("^"), "widehat" to Accent("^"), "bar" to Accent("¯"), "overline" to Accent("¯"), "vec" to Accent("→"),
    "overrightarrow" to Accent("→"), "dot" to Accent("˙"), "ddot" to Accent("¨"), "tilde" to Accent("~"), "widetilde" to Accent("~"),
    "underline" to Accent("_", true),
)
private val SPACES = mapOf(
    "," to "0.1667em", ":" to "0.2222em", ";" to "0.2778em", " " to "0.25em", "!" to "-0.1667em", "quad" to "1em", "qquad" to "2em",
)
private val FONTS = setOf("mathbf", "boldsymbol", "mathrm", "mathit", "mathbb", "textbf", "textit", "textrm", "mathsf", "mathtt", "mathcal")

private class MathEnv(val open: String = "", val close: String = "", val left: Boolean = false)

private val ENVS = mapOf(
    "matrix" to MathEnv(), "pmatrix" to MathEnv("(", ")"), "bmatrix" to MathEnv("[", "]"), "Bmatrix" to MathEnv("{", "}"),
    "vmatrix" to MathEnv("|", "|"), "Vmatrix" to MathEnv("‖", "‖"), "cases" to MathEnv("{", "", true),
)
private val DELIMS = mapOf('(' to "(", ')' to ")", '[' to "[", ']' to "]", '|' to "|", '<' to "⟨", '>' to "⟩", '/' to "/")
private val DELIM_COMMANDS = mapOf(
    "{" to "{", "}" to "}", "|" to "‖", "langle" to "⟨", "rangle" to "⟩", "lfloor" to "⌊", "rfloor" to "⌋", "lceil" to "⌈", "rceil" to "⌉",
    "vert" to "|", "Vert" to "‖", "lbrace" to "{", "rbrace" to "}",
)
private val BB_EXCEPTIONS = mapOf('C' to "ℂ", 'H' to "ℍ", 'N' to "ℕ", 'P' to "ℙ", 'Q' to "ℚ", 'R' to "ℝ", 'Z' to "ℤ")

private fun blackboard(text: String): String {
    val sb = StringBuilder()
    for (ch in text) {
        when {
            BB_EXCEPTIONS.containsKey(ch) -> sb.append(BB_EXCEPTIONS[ch])
            ch in 'A'..'Z' -> sb.appendCodePoint(0x1d538 + (ch - 'A'))
            ch in 'a'..'z' -> sb.appendCodePoint(0x1d552 + (ch - 'a'))
            ch in '0'..'9' -> sb.appendCodePoint(0x1d7d8 + (ch - '0'))
            else -> sb.append(ch)
        }
    }
    return sb.toString()
}

private fun tok(tag: String, text: String, attrs: Map<String, String> = emptyMap()) = MathNode(tag, attrs, emptyList(), text)
private fun el(tag: String, children: List<MathNode>, attrs: Map<String, String> = emptyMap()) = MathNode(tag, attrs, children)
private fun row(children: List<MathNode>): MathNode = if (children.size == 1) children[0] else el("mrow", children)

private class Atom(val node: MathNode, val limits: Boolean = false, val fn: Boolean = false)

private class MathParser(private val src: String, private val depth: Int) {
    var pos = 0
    var nodes = 0

    fun parseAll(): List<MathNode> {
        val out = sequence()
        skipSpace()
        if (pos < src.length) fail("unexpected closing token")
        return out
    }

    private fun skipSpace() { while (pos < src.length && src[pos].isWhitespace()) pos++ }
    private fun count() { if (++nodes > MAX_MATH_NODES) fail("too large") }

    private fun atStop(): Boolean {
        val rest = src.substring(pos, minOf(src.length, pos + 8))
        return rest.startsWith("}") || rest.startsWith("&") || rest.startsWith("\\\\") || Regex("""^\\(?:right|end)(?![A-Za-z])""").containsMatchIn(rest)
    }

    fun sequence(): List<MathNode> {
        if (depth > MAX_MATH_DEPTH) fail("too deep")
        val out = ArrayList<MathNode>()
        while (true) {
            skipSpace()
            if (pos >= src.length || atStop()) break
            val atom = withScripts()
            out.add(atom.node)
            count()
            if (atom.fn && src.getOrNull(pos) != '(' && atom.node.tag !in SCRIPTED) out.add(el("mspace", emptyList(), mapOf("width" to "0.1667em")))
        }
        return out
    }

    private fun child(): MathParser = MathParser(src, depth + 1).also { it.pos = pos }

    private fun group(): MathNode {
        pos++
        val inner = child()
        val list = inner.sequence()
        nodes += inner.nodes
        pos = inner.pos
        if (src.getOrNull(pos) != '}') fail("missing }")
        pos++
        return if (list.size == 1) list[0] else el("mrow", list)
    }

    private fun arg(): MathNode {
        skipSpace()
        if (pos >= src.length) fail("missing argument")
        if (src[pos] == '{') return group()
        if (atStop()) fail("missing argument")
        if (src[pos].isDigit()) return tok("mn", src[pos++].toString()) // TeX takes one digit: \frac12 is 1 over 2
        return atom().node
    }

    private fun rawGroup(): String {
        skipSpace()
        if (src.getOrNull(pos) != '{') fail("expected {")
        var d = 0
        val start = pos + 1
        var i = pos
        while (i < src.length) {
            val c = src[i]
            if (c == '\\') i++
            else if (c == '{') d++
            else if (c == '}' && --d == 0) { pos = i + 1; return src.substring(start, i) }
            i++
        }
        fail("missing }")
    }

    private fun withScripts(): Atom {
        val atom = atom()
        var limits = atom.limits
        var sub: MathNode? = null
        var sup: MathNode? = null
        while (true) {
            skipSpace()
            val c = src.getOrNull(pos)
            if (c == '^' || c == '_') {
                pos++
                val a = arg()
                if (c == '^') { if (sup != null) fail("double superscript"); sup = a } else { if (sub != null) fail("double subscript"); sub = a }
            } else if (c == '\'') {
                pos++
                val prime = tok("mo", "′")
                sup = sup?.let { el("mrow", listOf(it, prime)) } ?: prime
            } else if (src.startsWith("\\limits", pos)) { pos += 7; limits = true }
            else if (src.startsWith("\\nolimits", pos)) { pos += 9; limits = false }
            else break
        }
        if (sub == null && sup == null) return Atom(atom.node, limits, atom.fn)
        val base = atom.node
        val node = if (limits) {
            when {
                sub != null && sup != null -> el("munderover", listOf(base, sub, sup))
                sub != null -> el("munder", listOf(base, sub))
                else -> el("mover", listOf(base, sup!!))
            }
        } else {
            when {
                sub != null && sup != null -> el("msubsup", listOf(base, sub, sup))
                sub != null -> el("msub", listOf(base, sub))
                else -> el("msup", listOf(base, sup!!))
            }
        }
        return Atom(node, false, atom.fn)
    }

    private fun atom(): Atom {
        skipSpace()
        val c = src.getOrNull(pos) ?: fail("unexpected end")
        if (c == '{') return Atom(group())
        if (c == '\\') return command()
        if (c == '^' || c == '_') return Atom(el("mrow", emptyList()))
        if (c.isDigit() || (c == '.' && src.getOrNull(pos + 1)?.isDigit() == true)) {
            val m = Regex("""^(?:\d+(?:\.\d+)?|\.\d+)""").find(src.substring(pos))!!
            pos += m.value.length
            return Atom(tok("mn", m.value))
        }
        val cp = src.codePointAt(pos)
        val ch = String(Character.toChars(cp))
        pos += ch.length
        if (Character.isLetter(cp)) return Atom(tok("mi", ch))
        when (ch) {
            "-" -> return Atom(tok("mo", "−"))
            "*" -> return Atom(tok("mo", "∗"))
            "~" -> return Atom(el("mspace", emptyList(), mapOf("width" to "0.25em")))
            "+", "=", "<", ">", "/", "!", ",", ";", ":", ".", "|", "(", ")", "[", "]" -> return Atom(tok("mo", ch))
        }
        val type = Character.getType(cp)
        val symbolOrPunct = type in listOf(
            Character.MATH_SYMBOL, Character.CURRENCY_SYMBOL, Character.MODIFIER_SYMBOL, Character.OTHER_SYMBOL,
            Character.CONNECTOR_PUNCTUATION, Character.DASH_PUNCTUATION, Character.START_PUNCTUATION, Character.END_PUNCTUATION,
            Character.INITIAL_QUOTE_PUNCTUATION, Character.FINAL_QUOTE_PUNCTUATION, Character.OTHER_PUNCTUATION,
        ).map { it.toInt() }
        if (symbolOrPunct && ch !in "&%#$@`\"") return Atom(tok("mo", ch))
        fail("unsupported character $ch")
    }

    private fun delimiter(): String {
        skipSpace()
        val c = src.getOrNull(pos)
        if (c == '.') { pos++; return "" }
        if (c == '\\') {
            val m = Regex("""^\\([A-Za-z]+|.)""", RegexOption.DOT_MATCHES_ALL).find(src.substring(pos))!!
            val d = DELIM_COMMANDS[m.groupValues[1]] ?: fail("unknown delimiter")
            pos += m.value.length
            return d
        }
        if (c != null && DELIMS.containsKey(c)) { pos++; return DELIMS.getValue(c) }
        fail("bad delimiter")
    }

    private fun fence(ch: String): List<MathNode> =
        if (ch.isEmpty()) emptyList() else listOf(tok("mo", ch, mapOf("fence" to "true", "stretchy" to "true")))

    private fun command(): Atom {
        val m = Regex("""^\\([A-Za-z]+|.)""", RegexOption.DOT_MATCHES_ALL).find(src.substring(pos)) ?: fail("lone backslash")
        val name = m.groupValues[1]
        pos += m.value.length
        if (name.all { it in 'A'..'Z' || it in 'a'..'z' }) return named(name)
        SPACES[name]?.let { return Atom(el("mspace", emptyList(), mapOf("width" to it))) }
        ESCAPES[name]?.let { return Atom(tok(if (name in listOf("{", "}", "|")) "mo" else "mi", it)) }
        fail("unknown command \\$name")
    }

    private fun named(name: String): Atom {
        GREEK[name]?.let { return Atom(tok("mi", it)) }
        GREEK_UPPER[name]?.let { return Atom(tok("mi", it, mapOf("mathvariant" to "normal"))) }
        SYMBOL_IDENTS[name]?.let { return Atom(tok("mi", it, mapOf("mathvariant" to "normal"))) }
        SYMBOLS[name]?.let { return Atom(tok("mo", it)) }
        BIG_OPS[name]?.let { return Atom(tok("mo", it.ch, mapOf("largeop" to "true", "movablelimits" to "true")), limits = it.limits) }
        FUNCTIONS[name]?.let { return Atom(tok("mi", name), limits = it, fn = true) }
        SPACES[name]?.let { return Atom(el("mspace", emptyList(), mapOf("width" to it))) }
        if (name == "bmod") return Atom(tok("mo", "mod"))

        when (name) {
            "frac", "dfrac", "tfrac" -> {
                val num = arg()
                val den = arg()
                val f = el("mfrac", listOf(num, den))
                if (name == "frac") return Atom(f)
                return Atom(el("mstyle", listOf(f), mapOf("displaystyle" to if (name == "dfrac") "true" else "false", "scriptlevel" to "0")))
            }
            "binom" -> {
                val n = arg()
                val k = arg()
                return Atom(el("mrow", fence("(") + el("mfrac", listOf(n, k), mapOf("linethickness" to "0")) + fence(")")))
            }
            "sqrt" -> {
                skipSpace()
                if (src.getOrNull(pos) == '[') {
                    val end = src.indexOf(']', pos)
                    if (end == -1) fail("missing ]")
                    val index = MathParser(src.substring(pos + 1, end), depth + 1).parseAll()
                    pos = end + 1
                    val radicand = arg()
                    return Atom(el("mroot", listOf(radicand, row(index))))
                }
                return Atom(el("msqrt", listOf(arg())))
            }
            "text", "mbox", "textnormal" -> return Atom(tok("mtext", rawGroup()))
            "operatorname" -> return Atom(tok("mi", rawGroup().replace(Regex("\\s+"), "")), fn = true)
            "left" -> {
                val open = delimiter()
                val inner = child()
                val body = inner.sequence()
                nodes += inner.nodes
                pos = inner.pos
                if (!src.startsWith("\\right", pos)) fail("missing \\right")
                pos += 6
                val close = delimiter()
                return Atom(el("mrow", fence(open) + body + fence(close)))
            }
            "begin" -> return Atom(environment())
            "displaystyle", "textstyle", "scriptstyle" -> return Atom(el("mrow", emptyList()))
        }
        ACCENTS[name]?.let { a ->
            val base = arg()
            return Atom(el(if (a.under) "munder" else "mover", listOf(base, tok("mo", a.ch, mapOf("stretchy" to "true"))), mapOf((if (a.under) "accentunder" else "accent") to "true")))
        }
        if (name in FONTS) return Atom(font(name))
        fail("unknown command \\$name")
    }

    private fun font(name: String): MathNode {
        val arg = arg()
        fun apply(n: MathNode): MathNode {
            if (n.tag == "mi" || n.tag == "mn" || n.tag == "mo" || n.tag == "mtext") {
                val attrs = n.attrs.toMutableMap()
                var text = n.text ?: ""
                when (name) {
                    "mathbf", "boldsymbol", "textbf" -> { attrs["bold"] = "true"; if (name != "boldsymbol") attrs["mathvariant"] = "normal" }
                    "mathrm", "textrm" -> attrs["mathvariant"] = "normal"
                    "mathbb" -> { text = blackboard(text); attrs["mathvariant"] = "normal" }
                    "mathsf" -> { attrs["mathvariant"] = "normal"; attrs["sans"] = "true" }
                    "mathtt" -> { attrs["mathvariant"] = "normal"; attrs["mono"] = "true" }
                }
                return n.copy(text = text, attrs = attrs)
            }
            return if (n.children.isNotEmpty()) n.copy(children = n.children.map(::apply)) else n
        }
        return apply(arg)
    }

    private fun environment(): MathNode {
        val env = rawGroup().trim()
        val spec = ENVS[env] ?: fail("unknown environment $env")
        val rows = ArrayList<MathNode>()
        var cells = ArrayList<MathNode>()
        while (true) {
            val inner = child()
            val cell = inner.sequence()
            nodes += inner.nodes
            pos = inner.pos
            cells.add(el("mtd", listOf(row(cell.ifEmpty { listOf(el("mrow", emptyList())) }))))
            if (src.getOrNull(pos) == '&') {
                pos++
            } else if (src.startsWith("\\\\", pos)) {
                pos += 2
                rows.add(el("mtr", cells)); cells = ArrayList()
            } else if (src.startsWith("\\end", pos)) {
                pos += 4
                if (rawGroup().trim() != env) fail("mismatched \\end")
                // A trailing `\\` leaves one empty cell that is not a row.
                val only = cells.singleOrNull()?.children?.singleOrNull()
                val empty = only != null && only.tag == "mrow" && only.children.isEmpty()
                if (!empty || rows.isEmpty()) rows.add(el("mtr", cells))
                break
            } else fail("unterminated environment")
        }
        val table = el("mtable", rows, if (spec.left) mapOf("columnalign" to "left left", "columnspacing" to "1em") else mapOf("columnspacing" to "1em"))
        return el("mrow", fence(spec.open) + table + fence(spec.close))
    }

    private companion object {
        val SCRIPTED = setOf("msup", "msub", "msubsup", "munder", "mover", "munderover")
    }
}

/**
 * Parses LaTeX into MathML-shaped nodes.
 *
 * @return The tree, or null when the formula is empty, too long or uses something outside the supported subset.
 */
fun parseLatex(src: String): List<MathNode>? {
    if (src.isBlank() || src.length > MAX_MATH_LENGTH) return null
    return try {
        MathParser(src, 0).parseAll().takeIf { it.isNotEmpty() }
    } catch (_: MathError) {
        null
    } catch (_: StackOverflowError) {
        null
    }
}

/** A compact MathML-like string of a tree, used by tests: `<msup><mi>x</mi><mn>2</mn></msup>`. */
fun MathNode.toDebugString(): String {
    val a = if (attrs.isEmpty()) "" else attrs.entries.sortedBy { it.key }.joinToString("") { " ${it.key}=\"${it.value}\"" }
    return if (text != null) "<$tag$a>$text</$tag>" else "<$tag$a>${children.joinToString("") { it.toDebugString() }}</$tag>"
}
