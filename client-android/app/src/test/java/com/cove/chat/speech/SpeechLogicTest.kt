package com.cove.chat.speech

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import kotlin.math.sqrt
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ResamplerTest {
    private fun tone(hz: Int, rate: Int, seconds: Int = 1) = FloatArray(rate * seconds) { sin(2 * PI * hz * it / rate).toFloat() }

    private fun resample(input: FloatArray, rate: Int, piece: Int): FloatArray {
        val r = Resampler(rate)
        var at = 0
        while (at < input.size) {
            val part = input.copyOfRange(at, minOf(at + piece, input.size))
            r.feed(part)
            at += part.size
        }
        return r.finish()
    }

    private fun level(x: FloatArray) = sqrt(x.copyOfRange(500, x.size - 500).sumOf { (it * it).toDouble() } / (x.size - 1000))

    @Test fun keepsSpeechAndCutsWhatWouldFoldBack() {
        for (rate in listOf(48_000, 44_100, 24_000)) {
            val kept = resample(tone(1000, rate), rate, 4096)
            assertEquals(16_000, kept.size)
            assertEquals(0.707, level(kept), 0.01)
            // Above 8 kHz: dropping samples would turn this into a loud false tone.
            assertTrue("$rate", level(resample(tone(10_000, rate), rate, 4096)) < 0.01)
        }
        val out = resample(tone(1000, 48_000), 48_000, 4096)
        val want = tone(1000, 16_000)
        assertTrue((500 until 15_500).all { abs(out[it] - want[it]) < 0.02f })
    }

    @Test fun piecesDoNotShowAndSameRatePasses() {
        val input = tone(440, 44_100)
        assertArrayEquals(resample(input, 44_100, input.size), resample(input, 44_100, 317), 0f)
        val same = tone(440, 16_000)
        assertArrayEquals(same, resample(same, 16_000, 1000), 0f)
    }
}

private fun sha(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

class ModelStoreTest {
    @get:Rule val tmp = TemporaryFolder()
    private val data = ByteArray(200_000) { (it % 251).toByte() }
    private val file = ModelFile("m.gz", data.size.toLong(), sha(data))

    private fun answer(status: Int, bytes: ByteArray) = Fetched(status, bytes.inputStream()) {}

    private fun problem(store: ModelStore) = runBlocking {
        try {
            store.download(file)
            null
        } catch (e: SpeechError) {
            e.problem
        }
    }

    @Test fun keepsAFileOnlyWhenSizeAndHashMatch() {
        val store = ModelStore(tmp.newFolder(), { _, _ -> answer(200, data) })
        assertNull(problem(store))
        assertTrue(store.has(file))

        val wrong = ModelStore(tmp.newFolder(), { _, _ -> answer(200, ByteArray(data.size)) })
        assertEquals(SpeechProblem.Failed, problem(wrong))
        assertTrue(!wrong.has(file) && wrong.usedBytes() == 0L)

        val long = ModelStore(tmp.newFolder(), { _, _ -> answer(200, data + 1) })
        assertEquals(SpeechProblem.Failed, problem(long))
        val gone = ModelStore(tmp.newFolder(), { _, _ -> answer(404, ByteArray(0)) })
        assertEquals(SpeechProblem.Failed, problem(gone))
    }

    @Test fun goesOnWhereABrokenDownloadStopped() {
        val asked = mutableListOf<Long>()
        val store = ModelStore(tmp.newFolder(), { _, from ->
            asked += from
            if (from == 0L) answer(200, data.copyOf(70_000)) else answer(206, data.copyOfRange(from.toInt(), data.size))
        })
        assertEquals(SpeechProblem.Stopped, problem(store))
        assertNull(problem(store))
        assertEquals(listOf(0L, 70_000L), asked)
        assertArrayEquals(data, store.file(file).readBytes())
    }

    @Test fun tellsNoConnectionFromABreakAndAFullPhone() {
        assertEquals(SpeechProblem.Offline, problem(ModelStore(tmp.newFolder(), { _, _ -> throw IOException("unreachable") })))
        val breaks = object : InputStream() {
            var sent = false
            override fun read(): Int = throw IOException()
            override fun read(b: ByteArray): Int = if (sent) throw IOException("reset") else 10.also { sent = true }
        }
        assertEquals(SpeechProblem.Stopped, problem(ModelStore(tmp.newFolder(), { _, _ -> Fetched(200, breaks) {} })))
        assertEquals(SpeechProblem.Space, problem(ModelStore(tmp.newFolder(), { _, _ -> answer(200, data) }, { 1000L })))
    }
}

class VoiceTextFlowTest {
    @get:Rule val tmp = TemporaryFolder()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
    @After fun stop() = scope.cancel()

    /** Bytes for any manifest file, and a store that believes their size and hash. */
    private class Fixture(val tmp: TemporaryFolder, scope: CoroutineScope) {
        var online = true
        var find = true
        var heard: String? = "tr"
        var gate: CompletableDeferred<String>? = null
        val fetched = mutableListOf<String>()
        val textDir = tmp.newFolder()
        val texts = VoiceTexts { textDir }
        val root = tmp.newFolder()
        /** Real files cannot be made up to match the pinned hashes: the fake store writes them at full length. */
        val store = ModelStore(root)

        fun install(vararg files: ModelFile) = files.forEach { f ->
            store.file(f).parentFile!!.mkdirs()
            java.io.RandomAccessFile(store.file(f), "rw").use { it.setLength(f.size) }
        }

        val controller = SpeechController(
            ModelStore(root, { f, _ -> fetched += f.file; if (online) throw IllegalStateException("wrong") else throw IOException("offline") }),
            texts,
            object : SpeechEngine {
                override suspend fun detect(pcm: FloatArray, candidates: List<String>) = heard
                override suspend fun transcribe(pcm: FloatArray, model: Model, lang: String) = gate?.await() ?: "${model.id}:$lang"
            },
            { FloatArray(16) }, { find }, { "en" }, scope, Dispatchers.Unconfined
        )
    }

    private fun source(key: String = "m1", persist: Boolean = true) = VoiceSource(key, persist) { ByteArray(1) }
    private val helpers = SpeechManifest.HELPERS.toTypedArray()
    private val turkish = SpeechManifest.model("tr-az")!!

    @Test fun readsKeepsAndTogglesTheText() {
        val f = Fixture(tmp, scope)
        f.install(*helpers, turkish.data)
        f.controller.press(source())
        assertEquals(VoiceItem(VoicePhase.Done, text = "tr-az:tr"), f.controller.items["m1"])
        assertEquals("tr-az:tr", f.texts.load("m1"))
        f.controller.press(source())
        assertEquals(false, f.controller.items["m1"]!!.shown)
        f.controller.forget("m1")
        f.heard = null
        f.controller.press(source())
        assertEquals("tr-az:tr", f.controller.items["m1"]!!.text)
        assertTrue(f.fetched.isEmpty())
    }

    @Test fun whisperTextNeverReachesTheDisk() {
        val f = Fixture(tmp, scope)
        f.install(*helpers, turkish.data)
        f.controller.press(source("whisper:1", persist = false))
        assertEquals("tr-az:tr", f.controller.items["whisper:1"]!!.text)
        assertEquals(0, f.textDir.listFiles()!!.size)
    }

    @Test fun byItselfItNeverDownloads() {
        val f = Fixture(tmp, scope)
        f.controller.read(source(), manual = false)
        assertNull(f.controller.items["m1"])
        f.install(*helpers, SpeechManifest.model("ar")!!.data)
        f.controller.read(source(), manual = false)
        assertEquals(VoiceItem(VoicePhase.Error, problem = SpeechProblem.Other, model = "tr-az", lang = "tr"), f.controller.items["m1"])
        assertTrue(f.fetched.isEmpty())
    }

    @Test fun showsNoSpeechAndNoConnection() {
        val f = Fixture(tmp, scope)
        f.online = false
        f.controller.press(source())
        assertEquals(VoiceItem(VoicePhase.Error, problem = SpeechProblem.Offline, model = HELPERS_ID), f.controller.items["m1"])
        f.install(*helpers)
        f.heard = null
        f.controller.press(source())
        assertEquals("", f.controller.items["m1"]!!.text)
        f.heard = "tr"
        f.controller.press(source("m2"))
        assertEquals(VoiceItem(VoicePhase.Error, problem = SpeechProblem.Offline, model = "tr-az", lang = "tr"), f.controller.items["m2"])
    }

    @Test fun stoppingLeavesNothingBehind() {
        val f = Fixture(tmp, scope)
        f.install(*helpers, turkish.data)
        f.gate = CompletableDeferred()
        f.controller.press(source())
        assertEquals(VoicePhase.Working, f.controller.items["m1"]!!.phase)
        f.controller.press(source())
        f.gate!!.complete("late")
        assertNull(f.controller.items["m1"])
        assertNull(f.texts.load("m1"))
    }
}
