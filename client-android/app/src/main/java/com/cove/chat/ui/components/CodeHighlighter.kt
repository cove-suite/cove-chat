package com.cove.chat.ui.components

/**
 * Our own small code tokenizer: a port of client-web `lib/highlight/tokenizer.ts`. Keep the two in step (same token
 * kinds, same languages, same aliases). One scanner driven by a per-language description; it colours keywords,
 * strings, comments, numbers, types and calls well enough to read code in a chat bubble.
 */
enum class TokenKind { Keyword, String, Comment, Number, Type, Function }

/** One run of source text; a null [kind] is plain text. Joining every [text] gives the original code back exactly. */
data class CodeToken(val kind: TokenKind?, val text: String)

private class Lang(
    val kw: String = "",
    val ty: String = "",
    val ci: Boolean = false,
    val lc: List<String> = emptyList(),
    val bc: List<Pair<String, String>> = emptyList(),
    val q: String = "",
    val mq: String = "",
    val tq: Boolean = false,
    val chars: Boolean = false,
    val cap: Boolean = false,
    val call: Boolean = false,
    val at: Boolean = false,
    val dollar: Boolean = false,
    val dash: Boolean = false,
    val key: Boolean = false,
    val hashComment: Boolean = false,
    val mode: String = "",
) {
    val kwSet: Set<String> by lazy { words(kw) }
    val tySet: Set<String> by lazy { words(ty) }
    private fun words(w: String): Set<String> = w.split(' ').filter { it.isNotEmpty() }.map { if (ci) it.lowercase() else it }.toSet()
}

private const val JS_KW =
    "break case catch class const continue debugger default delete do else enum export extends false finally for from function if implements import in instanceof interface let new null of package private protected public return static super switch this throw true try typeof undefined var void while with yield async await as readonly abstract declare namespace type satisfies keyof get set"
private const val JS_TY = "string number boolean any unknown never object symbol bigint void Array Promise Record Map Set Partial Readonly Date Error"
private val SLASH = listOf("//")
private val C_BLOCK = listOf("/*" to "*/")

private val LANGS: Map<String, Lang> = mapOf(
    "js" to Lang(kw = JS_KW, ty = JS_TY, lc = SLASH, bc = C_BLOCK, q = "\"'", mq = "`", cap = true, call = true, at = true),
    "python" to Lang(
        kw = "False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case self cls",
        ty = "int float str bool list dict set tuple bytes object type complex range",
        lc = listOf("#"), q = "\"'", tq = true, cap = true, call = true, at = true,
    ),
    "go" to Lang(
        kw = "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil iota",
        ty = "int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 uintptr float32 float64 complex64 complex128 string bool byte rune error any comparable",
        lc = SLASH, bc = C_BLOCK, q = "\"'", mq = "`", cap = true, call = true,
    ),
    "rust" to Lang(
        kw = "as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while macro_rules",
        ty = "i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Result Box Rc Arc",
        lc = SLASH, bc = C_BLOCK, q = "\"'", chars = true, cap = true, call = true,
    ),
    "java" to Lang(
        kw = "abstract assert break case catch class const continue default do else enum extends final finally for goto if implements import instanceof interface native new package private protected public return static strictfp super switch synchronized this throw throws transient try volatile while true false null var record sealed permits yield",
        ty = "int long short byte float double boolean char void String Object Integer List Map Set",
        lc = SLASH, bc = C_BLOCK, q = "\"'", cap = true, call = true, at = true,
    ),
    "kotlin" to Lang(
        kw = "abstract as break by catch class companion const continue crossinline data do else enum external false final finally for fun get if import in infix init inline inner interface internal is it lateinit noinline null object open operator out override package private protected public reified return sealed set super suspend this throw true try typealias val var vararg when where while",
        ty = "Int Long Short Byte Float Double Boolean Char String Unit Any Nothing List Map Set Array",
        lc = SLASH, bc = C_BLOCK, q = "\"'", cap = true, call = true, at = true,
    ),
    "c" to Lang(
        kw = "auto break case const continue default do else enum extern for goto if inline register restrict return sizeof static struct switch typedef union volatile while class namespace template typename public private protected virtual override final new delete this try catch throw using operator constexpr nullptr true false noexcept explicit friend mutable static_cast dynamic_cast const_cast reinterpret_cast",
        ty = "int long short char float double void unsigned signed bool size_t int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t string vector map set auto",
        lc = SLASH, bc = C_BLOCK, q = "\"'", call = true,
    ),
    "csharp" to Lang(
        kw = "abstract as base break case catch checked class const continue default delegate do else enum event explicit extern false finally fixed for foreach goto if implicit in interface internal is lock namespace new null operator out override params private protected public readonly ref return sealed sizeof stackalloc static struct switch this throw true try typeof unchecked unsafe using virtual volatile while async await var record init get set yield where when",
        ty = "int long short byte sbyte uint ulong ushort float double decimal bool char string object void dynamic List Dictionary Task",
        lc = SLASH, bc = C_BLOCK, q = "\"'", cap = true, call = true,
    ),
    "swift" to Lang(
        kw = "actor any as associatedtype async await break case catch class continue default defer deinit do else enum extension fallthrough false fileprivate final for func guard if import in indirect infix init inout internal is lazy let nil open operator override postfix prefix private protocol public repeat rethrows return self Self static struct subscript super switch throw throws true try typealias var where while willSet didSet",
        ty = "Int Int8 Int16 Int32 Int64 UInt Float Double Bool String Character Array Dictionary Set Optional Any AnyObject Void",
        lc = SLASH, bc = C_BLOCK, q = "\"", cap = true, call = true, at = true,
    ),
    "sql" to Lang(
        kw = "select from where and or not in is null like between join inner left right full outer cross on as group by order having limit offset insert into values update set delete create table alter drop index view primary key foreign references unique default constraint distinct union all case when then else end exists asc desc with returning begin commit rollback truncate add column if cascade true false",
        ty = "int integer bigint smallint serial text varchar char boolean bool date time timestamp timestamptz numeric decimal float double real json jsonb uuid blob",
        ci = true, lc = listOf("--"), bc = C_BLOCK, q = "'\"", call = true,
    ),
    "bash" to Lang(
        kw = "if then else elif fi for while until do done case esac in function select time return exit break continue local export readonly declare unset source alias echo cd set shift trap true false",
        lc = listOf("#"), hashComment = true, q = "\"'", dollar = true,
    ),
    "json" to Lang(kw = "true false null", q = "\"", key = true),
    "yaml" to Lang(kw = "true false null yes no on off", lc = listOf("#"), hashComment = true, q = "\"'", key = true, dash = true),
    "markup" to Lang(mode = "markup", q = "\"'"),
    "css" to Lang(mode = "css", bc = C_BLOCK, q = "\"'", dash = true),
    "generic" to Lang(
        kw = "if else for while do return function fn func def class struct enum interface import export from as in is not and or new null nil none true false try catch except finally throw raise switch case break continue let var const static public private protected",
        lc = listOf("//", "#"), hashComment = true, bc = C_BLOCK, q = "\"'", mq = "`", cap = true, call = true,
    ),
)

private val ALIASES: Map<String, String> = buildMap {
    fun alias(target: String, vararg names: String) = names.forEach { put(it, target) }
    alias("js", "js", "jsx", "mjs", "cjs", "javascript", "ts", "tsx", "typescript", "node")
    alias("python", "py", "python", "python3", "py3")
    alias("go", "go", "golang")
    alias("rust", "rs", "rust")
    alias("java", "java")
    alias("kotlin", "kt", "kts", "kotlin")
    alias("c", "c", "h", "cpp", "c++", "cc", "cxx", "hpp", "hh")
    alias("csharp", "cs", "csharp", "c#")
    alias("swift", "swift")
    alias("sql", "sql", "mysql", "postgres", "postgresql", "psql", "sqlite")
    alias("bash", "bash", "sh", "shell", "zsh", "console", "shellscript")
    alias("json", "json", "jsonc", "json5")
    alias("yaml", "yaml", "yml")
    alias("markup", "html", "xml", "svg", "xhtml", "htm", "vue")
    alias("css", "css", "scss", "less")
}

/** The canonical language id for a fence label (`golang` becomes `go`); unknown labels map to `generic`. */
fun canonicalCodeLanguage(label: String): String = ALIASES[label.trim().lowercase()] ?: "generic"

/** Longest source that is coloured; bigger blocks stay plain so a huge paste cannot stall the UI. */
const val MAX_HIGHLIGHT_LENGTH = 20000

private val NUMBER = Regex("""^(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?[a-zA-Z]*|\.\d[\d_]*(?:[eE][+-]?\d+)?)""")
private val CHAR_LIT = Regex("""^'(?:\\.[^'\n]{0,8}|[^\\'\n])'""")
private val LIFETIME = Regex("""^'[A-Za-z_]\w*""")
private val DOLLAR_VAR = Regex("""^\$(?:\{[^}\n]*\}|\w+|[@#?*!$-])""")
private val AT_NAME = Regex("""^@\w+""")
private val ATTR = Regex("""^[\w:@.-]+""")
private val TAG_NAME = Regex("""^[\w:.-]*""")
private val CSS_NUMBER = Regex("""^(?:\d+\.?\d*|\.\d+)(?:%|[a-zA-Z]+)?""")
private val CSS_HEX = Regex("""^#[\da-fA-F]{3,8}\b""")

private fun isIdentStart(c: Char, dash: Boolean) = c.isLetter() || c == '_' || (!dash && c == '$')
private fun isIdentPart(c: Char, dash: Boolean) = c.isLetterOrDigit() || c == '_' || (if (dash) c == '-' else c == '$')
private fun isIdentChar(c: Char?) = c != null && (c.isLetterOrDigit() || c == '_' || c == '$')

private class TokenOut {
    val list = ArrayList<CodeToken>()
    fun push(kind: TokenKind?, text: String) {
        if (text.isEmpty()) return
        val last = list.lastOrNull()
        if (last != null && last.kind == kind) list[list.lastIndex] = CodeToken(kind, last.text + text) else list.add(CodeToken(kind, text))
    }
}

private fun stringEnd(s: String, i: Int, q: Char, multi: Boolean): Int {
    var j = i + 1
    while (j < s.length) {
        val c = s[j]
        if (c == '\\' && q != '`') { j += 2; continue }
        if (c == q) return j + 1
        if (c == '\n' && !multi) return j
        j++
    }
    return s.length
}

private fun readIdent(s: String, i: Int, dash: Boolean): String? {
    if (i >= s.length || !isIdentStart(s[i], dash)) return null
    var j = i + 1
    while (j < s.length && isIdentPart(s[j], dash)) j++
    return s.substring(i, minOf(j, i + 128))
}

private fun scanMarkup(s: String): List<CodeToken> {
    val out = TokenOut()
    var i = 0
    while (i < s.length) {
        if (s.startsWith("<!--", i)) {
            val end = s.indexOf("-->", i + 4)
            val stop = if (end == -1) s.length else end + 3
            out.push(TokenKind.Comment, s.substring(i, stop)); i = stop
        } else if (s[i] == '<' && s.getOrNull(i + 1)?.let { it.isLetter() || it == '/' || it == '!' || it == '?' } == true) {
            var j = i + 1
            if (s[j] == '/' || s[j] == '!' || s[j] == '?') j++
            val name = TAG_NAME.find(s.substring(j))!!.value
            out.push(null, s.substring(i, j))
            out.push(TokenKind.Keyword, name)
            j += name.length
            while (j < s.length && s[j] != '>') {
                val c = s[j]
                if (c == '"' || c == '\'') {
                    val end = stringEnd(s, j, c, true)
                    out.push(TokenKind.String, s.substring(j, end)); j = end
                } else {
                    val attr = ATTR.find(s.substring(j))
                    if (attr != null) { out.push(TokenKind.Type, attr.value); j += attr.value.length }
                    else { out.push(null, c.toString()); j++ }
                }
            }
            if (j < s.length) { out.push(null, ">"); j++ }
            i = j
        } else {
            val next = s.indexOf('<', i + 1)
            val stop = if (next == -1) s.length else next
            out.push(null, s.substring(i, stop)); i = stop
        }
    }
    return out.list
}

private fun scanCss(s: String): List<CodeToken> {
    val out = TokenOut()
    var depth = 0
    var i = 0
    while (i < s.length) {
        val c = s[i]
        when {
            s.startsWith("/*", i) -> {
                val end = s.indexOf("*/", i + 2)
                val stop = if (end == -1) s.length else end + 2
                out.push(TokenKind.Comment, s.substring(i, stop)); i = stop
            }
            c == '"' || c == '\'' -> { val end = stringEnd(s, i, c, false); out.push(TokenKind.String, s.substring(i, end)); i = end }
            c == '{' -> { depth++; out.push(null, "{"); i++ }
            c == '}' -> { depth = maxOf(0, depth - 1); out.push(null, "}"); i++ }
            c == '@' -> {
                val m = Regex("""^@[\w-]+""").find(s.substring(i))
                out.push(TokenKind.Keyword, m?.value ?: "@"); i += m?.value?.length ?: 1
            }
            c == '#' && CSS_HEX.containsMatchIn(s.substring(i)) -> {
                val m = CSS_HEX.find(s.substring(i))!!
                out.push(TokenKind.Number, m.value); i += m.value.length
            }
            c.isDigit() || (c == '.' && s.getOrNull(i + 1)?.isDigit() == true && !isIdentChar(s.getOrNull(i - 1))) -> {
                val m = CSS_NUMBER.find(s.substring(i))!!
                out.push(TokenKind.Number, m.value); i += m.value.length
            }
            c.isLetter() || c == '_' || c == '-' -> {
                var j = i + 1
                while (j < s.length && (s[j].isLetterOrDigit() || s[j] == '_' || s[j] == '-')) j++
                val word = s.substring(i, j)
                val after = Regex("""^\s*(\(|:)""").find(s.substring(j))?.groupValues?.get(1)
                when {
                    after == "(" -> out.push(TokenKind.Function, word)
                    depth > 0 && after == ":" -> out.push(TokenKind.Type, word)
                    depth == 0 -> out.push(if (word.startsWith("-")) null else TokenKind.Keyword, word)
                    else -> out.push(null, word)
                }
                i = j
            }
            else -> { out.push(null, c.toString()); i++ }
        }
    }
    return out.list
}

private fun scanGeneric(s: String, lang: Lang): List<CodeToken> {
    val out = TokenOut()
    var i = 0
    var atLineStart = true
    outer@ while (i < s.length) {
        val c = s[i]
        if (c == '\n') { out.push(null, "\n"); i++; atLineStart = true; continue }
        if (c == ' ' || c == '\t' || c == '\r') { out.push(null, c.toString()); i++; continue }
        val lineStart = atLineStart
        atLineStart = false

        for (lc in lang.lc) {
            if (!s.startsWith(lc, i)) continue
            if (lang.hashComment && lc == "#" && !lineStart && !(s.getOrNull(i - 1) ?: ' ').isWhitespace()) continue
            val nl = s.indexOf('\n', i)
            val stop = if (nl == -1) s.length else nl
            out.push(TokenKind.Comment, s.substring(i, stop)); i = stop
            continue@outer
        }
        for ((open, close) in lang.bc) {
            if (!s.startsWith(open, i)) continue
            val end = s.indexOf(close, i + open.length)
            val stop = if (end == -1) s.length else end + close.length
            out.push(TokenKind.Comment, s.substring(i, stop)); i = stop
            continue@outer
        }

        if (lang.tq && (s.startsWith("\"\"\"", i) || s.startsWith("'''", i))) {
            val q = s.substring(i, i + 3)
            val end = s.indexOf(q, i + 3)
            val stop = if (end == -1) s.length else end + 3
            out.push(TokenKind.String, s.substring(i, stop)); i = stop
            continue
        }
        if (c in lang.mq) { val end = stringEnd(s, i, c, true); out.push(TokenKind.String, s.substring(i, end)); i = end; continue }
        if (c in lang.q) {
            if (c == '\'' && lang.chars) {
                val m = CHAR_LIT.find(s.substring(i, minOf(s.length, i + 14)))
                if (m != null) { out.push(TokenKind.String, m.value); i += m.value.length }
                else {
                    val life = LIFETIME.find(s.substring(i))
                    out.push(if (life != null) TokenKind.Type else null, life?.value ?: c.toString())
                    i += life?.value?.length ?: 1
                }
                continue
            }
            val end = stringEnd(s, i, c, false)
            val isKey = lang.key && Regex("""^\s*:""").containsMatchIn(s.substring(end, minOf(s.length, end + 40)))
            out.push(if (isKey) TokenKind.Type else TokenKind.String, s.substring(i, end)); i = end
            continue
        }

        if (lang.dollar && c == '$') {
            val m = DOLLAR_VAR.find(s.substring(i))
            if (m != null) { out.push(TokenKind.Type, m.value); i += m.value.length; continue }
        }
        if (lang.at && c == '@' && s.getOrNull(i + 1)?.let { it.isLetter() || it == '_' } == true) {
            val m = AT_NAME.find(s.substring(i))!!
            out.push(TokenKind.Type, m.value); i += m.value.length; continue
        }

        if ((c.isDigit() || (c == '.' && s.getOrNull(i + 1)?.isDigit() == true && !isIdentChar(s.getOrNull(i - 1)))) && !isIdentChar(s.getOrNull(i - 1))) {
            val m = NUMBER.find(s.substring(i, minOf(s.length, i + 64)))
            if (m != null) { out.push(TokenKind.Number, m.value); i += m.value.length; continue }
        }

        val word = readIdent(s, i, lang.dash)
        if (word != null) {
            val key = if (lang.ci) word.lowercase() else word
            val after = i + word.length
            val kind = when {
                key in lang.kwSet -> TokenKind.Keyword
                key in lang.tySet -> TokenKind.Type
                lang.key && lang.dash && Regex("""^\s*:(?!:)""").containsMatchIn(s.substring(after, minOf(s.length, after + 8))) -> TokenKind.Type
                lang.call && s.getOrNull(after) == '(' -> TokenKind.Function
                lang.cap && word[0].isUpperCase() && word.any { it.isLowerCase() } -> TokenKind.Type
                else -> null
            }
            out.push(kind, word); i += word.length
            continue
        }

        out.push(null, c.toString()); i++
    }
    return out.list
}

/**
 * Colours [code] for the language named by a fence [label].
 *
 * @return Runs whose texts concatenate to exactly [code]; very large input comes back as one plain run.
 */
fun tokenizeCode(label: String, code: String): List<CodeToken> {
    if (code.length > MAX_HIGHLIGHT_LENGTH) return listOf(CodeToken(null, code))
    val lang = LANGS.getValue(canonicalCodeLanguage(label))
    return when (lang.mode) {
        "markup" -> scanMarkup(code)
        "css" -> scanCss(code)
        else -> scanGeneric(code, lang)
    }
}

/** A tiny least-recently-used cache (access order), used for tokens and maths layouts. */
class LruCache<K : Any, V : Any>(private val max: Int) {
    private val map = object : LinkedHashMap<K, V>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<K, V>?): Boolean = size > max
    }
    @Synchronized fun get(key: K): V? = map[key]
    @Synchronized fun put(key: K, value: V) { map[key] = value }
    @Synchronized fun size(): Int = map.size
}

private val TOKEN_CACHE = LruCache<String, List<CodeToken>>(500)

/** Highlights a block, cached per language plus code text (500 entries), so recomposition and scrolling never tokenize twice. */
fun highlightCode(label: String, code: String): List<CodeToken> {
    val key = label.lowercase() + "\u0000" + code
    TOKEN_CACHE.get(key)?.let { return it }
    return tokenizeCode(label, code).also { TOKEN_CACHE.put(key, it) }
}
