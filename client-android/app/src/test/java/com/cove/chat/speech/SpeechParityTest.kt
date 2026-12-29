package com.cove.chat.speech

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

private fun repoFile(path: String): File =
    generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, path) }.first { it.exists() }

private const val WEB = "client-web/src/domains/speech"

class SpeechParityTest {
    private val manifest = repoFile("$WEB/manifest.ts").readText()

    @Test fun sameCommit() {
        assertEquals(Regex("COMMIT = '([0-9a-f]+)'").find(manifest)!!.groupValues[1], SpeechManifest.COMMIT)
    }

    @Test fun sameHelpers() {
        val web = Regex("""\w+: \{ file: '([^']+)', size: (\d+), sha256: '([0-9a-f]+)' \}""").findAll(manifest)
            .map { ModelFile(it.groupValues[1], it.groupValues[2].toLong(), it.groupValues[3]) }.toList()
        assertEquals(3, web.size)
        assertEquals(web, SpeechManifest.HELPERS)
    }

    @Test fun sameModels() {
        val web = Regex("""\{ id: '([^']+)', file: '([^']+)', size: (\d+), sha256: '([0-9a-f]+)', langs: \[([^\]]*)] }""")
            .findAll(manifest).map { m ->
                val (id, file, size, sha, langs) = m.destructured
                Model(id, ModelFile(file, size.toLong(), sha), Regex("'([^']+)'").findAll(langs).map { it.groupValues[1] }.toList())
            }.toList()
        assertTrue(web.size > 30)
        assertEquals(web, SpeechManifest.MODELS)
    }

    private fun flat(o: JsonElement, prefix: String = ""): Map<String, String> =
        if (o is JsonObject) o.entries.flatMap { (k, v) -> flat(v, if (prefix.isEmpty()) k else "$prefix.$k").entries }.associate { it.key to it.value }
        else mapOf(prefix to o.jsonPrimitive.content)

    @Test fun sameWordsInAllFiveLanguages() {
        for ((lang, table) in SpeechStrings.tables) {
            val web = Json.parseToJsonElement(repoFile("$WEB/strings/$lang.json").readText()).jsonObject.getValue("speech")
            assertEquals(lang, flat(web), table)
        }
        assertEquals(5, SpeechStrings.tables.size)
    }

    @Test fun placeholdersAreFilled() {
        assertEquals("Downloading Turkish, 14 of 31 MB", SpeechStrings.text("en", "downloading", "language" to "Turkish", "loaded" to "14", "total" to "31"))
        assertEquals("Try again", SpeechStrings.text("xx", "retry"))
    }

    /** The page's engine calls the same WebAssembly exports as the web's. */
    @Test fun engineCallsTheSameExports() {
        val call = Regex("""'(tiny(?:asr|lid)_\w+)'""")
        fun calls(path: String) = call.findAll(repoFile(path).readText()).map { it.groupValues[1] }.toList()
        val web = calls("$WEB/engine/engine.ts")
        assertTrue(web.isNotEmpty())
        assertEquals(web, calls("client-android/app/src/main/assets/speech/engine.js"))
    }

    @Test fun modelChoiceFollowsTheWeb() {
        fun id(code: String, vararg here: String) = SpeechManifest.modelFor(code, here.toSet())?.id
        assertEquals("en-es-it-pt", id("en"))
        assertEquals("en-fa", id("en", "en-fa"))
        assertEquals("en-fa", id("fa"))
        assertEquals("ar", id("ar"))
        assertEquals("tr-az", id("tr"))
        assertEquals("en-ru-uk", id("ru"))
        assertEquals("bn", id("bn"))
        assertEquals("gu-bn-pa-si-or-as", id("bn", "gu-bn-pa-si-or-as"))
        assertEquals("en-fa" to "en", SpeechManifest.fixedChoice("ru", setOf("en-fa")).let { it.first.id to it.second })
        assertEquals("tr-az" to "tr", SpeechManifest.fixedChoice("tr", setOf("tr-az", "ar")).let { it.first.id to it.second })
        assertEquals(listOf("fa", "en"), SpeechManifest.modelLanguages(SpeechManifest.model("en-fa")!!))
        assertEquals("tr", SpeechManifest.allLanguages("tr").first())
    }

    @Test fun oldWebViewsAreLeftOut() {
        assertTrue(Speech.runsOn("Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36"))
        assertTrue(!Speech.runsOn("Mozilla/5.0 (Linux; Android 8; wv) Chrome/80.0.0.0 Mobile"))
        assertTrue(!Speech.runsOn(""))
    }
}
