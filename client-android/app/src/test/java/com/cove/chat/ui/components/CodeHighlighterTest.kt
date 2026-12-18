package com.cove.chat.ui.components

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CodeHighlighterTest {
    private fun kinds(label: String, code: String) = tokenizeCode(label, code).filter { it.kind != null }.map { it.kind!! to it.text }

    @Test
    fun tokensJoinBackToTheSource() {
        val samples = mapOf(
            "go" to "package main\n\nfunc main() {\n\tfmt.Println(\"hi\") // greet\n}\n",
            "python" to "def f(x):\n    '''doc'''\n    return x * 2  # twice\n",
            "rust" to "fn main<'a>() { let c = 'x'; }",
            "html" to "<div class=\"a\">hi</div><!-- c -->",
            "css" to "a { color: #fff; margin: 0 4px; } /* c */",
            "weird" to "anything $ ? ~ goes",
        )
        for ((lang, code) in samples) assertEquals(lang, code, tokenizeCode(lang, code).joinToString("") { it.text })
    }

    @Test
    fun colorsKeywordsStringsCommentsAndNumbers() {
        val k = kinds("go", "func main() { x := 42 // note\n s := \"a\" }")
        assertTrue(k.contains(TokenKind.Keyword to "func"))
        assertTrue(k.contains(TokenKind.Number to "42"))
        assertTrue(k.contains(TokenKind.Comment to "// note"))
        assertTrue(k.contains(TokenKind.String to "\"a\""))
        assertTrue(k.contains(TokenKind.Function to "main"))
    }

    @Test
    fun aliasesMapToTheirLanguage() {
        assertEquals("go", canonicalCodeLanguage("golang"))
        assertEquals("js", canonicalCodeLanguage("TSX"))
        assertEquals("python", canonicalCodeLanguage(" py "))
        assertEquals("generic", canonicalCodeLanguage("nonsense"))
        assertEquals("generic", canonicalCodeLanguage(""))
    }

    @Test
    fun pythonTripleQuotesAndHashComments() {
        val k = kinds("python", "x = \"\"\"a\nb\"\"\"  # c")
        assertTrue(k.contains(TokenKind.String to "\"\"\"a\nb\"\"\""))
        assertTrue(k.contains(TokenKind.Comment to "# c"))
    }

    @Test
    fun hugeSourcesStayPlain() {
        val big = "x".repeat(MAX_HIGHLIGHT_LENGTH + 1)
        val toks = tokenizeCode("go", big)
        assertEquals(1, toks.size)
        assertEquals(null, toks[0].kind)
    }

    @Test
    fun cacheKeepsAtMost500Entries() {
        val cache = LruCache<Int, Int>(500)
        for (i in 0 until 600) cache.put(i, i)
        assertEquals(500, cache.size())
        assertEquals(null, cache.get(0))
        assertEquals(599, cache.get(599))
        assertTrue(highlightCode("go", "var a = 1") === highlightCode("go", "var a = 1"))
    }
}
