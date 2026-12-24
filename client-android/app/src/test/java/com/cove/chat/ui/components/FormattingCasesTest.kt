package com.cove.chat.ui.components

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The cases both clients share (`docs/formatting-cases.json`), so web and Android read a message the same way. */
class FormattingCasesTest {
    private fun node(type: String, vararg fields: Pair<String, JsonElement>) = JsonObject(mapOf("type" to JsonPrimitive(type), *fields))
    private fun s(v: String) = JsonPrimitive(v)

    private fun inline(n: MdInline): JsonObject = when (n) {
        is MdInline.Text -> node("text", "value" to s(n.value))
        is MdInline.Code -> node("code", "value" to s(n.value))
        is MdInline.Styled -> node(if (n.kind == MdInline.Kind.Spoiler) "spoiler" else n.kind.name.lowercase(), "children" to inlines(n.children))
        is MdInline.Link -> node("link", "href" to s(n.href), "children" to inlines(n.children))
        is MdInline.Auto -> node(if (n.href.startsWith("mailto:")) "email" else "url", "value" to s(n.value), "href" to s(n.href))
        is MdInline.Mention -> node("mention", "value" to s(n.value))
        is MdInline.Math -> node("math", "value" to s(n.value), "display" to JsonPrimitive(n.display))
    }

    private fun inlines(list: List<MdInline>) = JsonArray(list.map(::inline))

    private fun block(b: MdBlock): JsonObject = when (b) {
        is MdBlock.Text -> node("text", "children" to inlines(b.children))
        is MdBlock.Code -> node("code", "value" to s(b.value), "lang" to s(b.lang))
        is MdBlock.Math -> node("math", "value" to s(b.value))
        is MdBlock.Quote -> node("quote", "children" to JsonArray(b.children.map(::block)))
        else -> error("not used by the shared cases: $b")
    }

    @Test
    fun parsesTheSharedCases() {
        val file = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "docs/formatting-cases.json") }.first { it.isFile }
        val cases = Json.parseToJsonElement(file.readText()).jsonArray
        assertTrue(cases.isNotEmpty())
        val wrong = cases.map { it.jsonObject }.mapNotNull { case ->
            val got = JsonArray(parseMarkdown(case.getValue("text").jsonPrimitive.content).map(::block))
            if (got == case.getValue("tree")) null else "${case.getValue("name").jsonPrimitive.content}: $got"
        }
        assertEquals("", wrong.joinToString("\n"))
    }

    @Test
    fun spokenTextAndCoverBoxes() {
        assertEquals("Yes! Hidden text and Hidden text.", spokenText("Yes! one and two.", listOf(5 until 8, 13 until 16), "Hidden text"))
        assertEquals("Hidden text", spokenText("abc", listOf(0 until 3, 1 until 2), "Hidden text"))
        // Neighbouring letters join into one box; a gap (bidi) stays uncovered.
        assertEquals(listOf(0f to 20f, 40f to 50f), mergeSpans(listOf(10f to 20f, 40f to 50f, 0f to 10f)))
    }
}
