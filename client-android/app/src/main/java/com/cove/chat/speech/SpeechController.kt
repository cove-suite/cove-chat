package com.cove.chat.speech

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlin.coroutines.CoroutineContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.isActive
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** The speech engine; audio is mono float at 16 kHz. */
interface SpeechEngine {
    /** Which of [candidates] is spoken, or null when nobody speaks. */
    suspend fun detect(pcm: FloatArray, candidates: List<String>): String?
    suspend fun transcribe(pcm: FloatArray, model: Model, lang: String): String
}

/** A voice message to read. [persist] is false for Whisper: its text stays in memory. */
class VoiceSource(val key: String, val persist: Boolean, val audio: suspend () -> ByteArray)

enum class VoicePhase { Working, Done, Error }

data class VoiceItem(
    val phase: VoicePhase,
    /** Whether the lines under the waveform are open. */
    val shown: Boolean = true,
    /** Done: empty means nobody speaks. */
    val text: String? = null,
    val problem: SpeechProblem? = null,
    /** The download this waits for, or would need. */
    val model: String? = null,
    val lang: String? = null
)

data class Progress(val loaded: Long, val total: Long)

/** The download id of the small files every language needs. */
const val HELPERS_ID = "helpers"

/**
 * Voice messages as text: what each bubble shows, and the downloads (web `speech.store.ts` and `downloads.store.ts`).
 * Everything is called on [scope]'s thread; files and decoding run on [io].
 */
class SpeechController(
    private val store: ModelStore,
    private val texts: VoiceTexts,
    private val engine: SpeechEngine,
    private val decode: (ByteArray) -> FloatArray,
    private val findLanguage: () -> Boolean,
    private val appLang: () -> String,
    private val scope: CoroutineScope,
    private val io: CoroutineContext
) {
    val items = mutableStateMapOf<String, VoiceItem>()

    /** Downloads under way, by model id or [HELPERS_ID]. */
    val running = mutableStateMapOf<String, Progress>()

    /** The last download of this id that did not finish. */
    val failed = mutableStateMapOf<String, SpeechProblem>()

    /** Models on this device. */
    var stored by mutableStateOf(emptySet<String>())
        private set

    private val reading = HashMap<String, Job>()
    private val downloads = HashMap<String, Pair<Job, CompletableDeferred<SpeechProblem?>>>()
    private val oneAtATime = Mutex()

    suspend fun refreshStored(): Set<String> = withContext(io) { store.storedModels() }.also { stored = it }

    // ── Downloads ──────────────────────────────────────────────────────────────────────────────────────────────

    /** Downloads the files not yet here as one item. A second caller joins the download under way. */
    private fun start(id: String, files: List<ModelFile>): CompletableDeferred<SpeechProblem?> {
        downloads[id]?.let { return it.second }
        val result = CompletableDeferred<SpeechProblem?>()
        val job = scope.launch(start = CoroutineStart.LAZY) {
            var problem: SpeechProblem? = null
            try {
                val missing = withContext(io) { files.filterNot(store::has) }
                if (missing.isNotEmpty()) {
                    val total = missing.sumOf { it.size }
                    failed.remove(id)
                    running[id] = Progress(0, total)
                    var before = 0L
                    var shown = 0L
                    for (f in missing) {
                        withContext(io) {
                            store.download(f) { n ->
                                // A few hundred updates are plenty for a bar.
                                if (before + n - shown >= total / 200 || n == f.size) {
                                    shown = before + n
                                    val now = Progress(shown, total)
                                    scope.launch { if (id in running) running[id] = now }
                                }
                            }
                        }
                        before += f.size
                    }
                }
                refreshStored()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                problem = (e as? SpeechError)?.problem ?: SpeechProblem.Failed
                failed[id] = problem
            }
            result.complete(problem)
        }
        downloads[id] = job to result
        job.invokeOnCompletion { cause ->
            downloads.remove(id)
            running.remove(id)
            if (cause != null) {
                // Stopped by hand: nothing half-done stays behind.
                files.forEach(store::dropPart)
                failed[id] = SpeechProblem.Stopped
                result.complete(SpeechProblem.Stopped)
            }
        }
        job.start()
        return result
    }

    private suspend fun finish(download: CompletableDeferred<SpeechProblem?>) {
        download.await()?.let { throw SpeechError(it) }
    }

    private fun helperFiles(find: Boolean) =
        if (find) SpeechManifest.HELPERS else listOf(SpeechManifest.VAD, SpeechManifest.PARA)

    private suspend fun hasHelpers(find: Boolean) = withContext(io) { helperFiles(find).all(store::has) }

    private suspend fun ensureHelpers(find: Boolean) {
        finish(start(HELPERS_ID, helperFiles(find)))
        // The download joined may have been one without the language finder.
        if (!hasHelpers(find)) finish(start(HELPERS_ID, helperFiles(find)))
    }

    private suspend fun downloadModel(model: Model) = finish(start(model.id, listOf(model.data)))

    /** The settings button: the small files too, so that the language works without a connection. */
    fun download(model: Model) {
        start(HELPERS_ID, helperFiles(findLanguage()))
        start(model.id, listOf(model.data))
    }

    fun stopDownload(id: String) {
        downloads[id]?.first?.cancel()
    }

    fun remove(model: Model) {
        scope.launch {
            withContext(io) { store.remove(model.data) }
            // The small files go with the last language.
            if (refreshStored().isEmpty()) withContext(io) { SpeechManifest.HELPERS.forEach(store::remove) }
        }
    }

    fun removeAllModels() {
        downloads.keys.toList().forEach(::stopDownload)
        scope.launch {
            withContext(io) { store.removeAll() }
            refreshStored()
        }
    }

    // ── Messages ───────────────────────────────────────────────────────────────────────────────────────────────

    /** Stops the work on a message and takes its lines away. */
    fun forget(key: String) {
        val job = reading.remove(key)
        if (job != null) {
            job.cancel()
            items[key]?.model?.let(::stopDownload)
        }
        items.remove(key)
    }

    fun forgetWhere(match: (String) -> Boolean) {
        (items.keys + reading.keys).filter(match).forEach(::forget)
    }

    fun toggle(key: String) {
        items[key]?.let { items[key] = it.copy(shown = !it.shown) }
    }

    /** The button: stop while working, hide or show a text, else read. */
    fun press(src: VoiceSource) {
        when (items[src.key]?.phase) {
            VoicePhase.Working -> forget(src.key)
            VoicePhase.Done -> toggle(src.key)
            else -> read(src, manual = true)
        }
    }

    /**
     * Turns a voice message into text. [manual] is a press: it downloads what is missing. Otherwise only what is on
     * the device is used.
     */
    fun read(src: VoiceSource, manual: Boolean) {
        if (src.key in reading) return
        val job = scope.launch(start = CoroutineStart.LAZY) { run(src, manual) }
        reading[src.key] = job
        job.start()
    }

    private suspend fun run(src: VoiceSource, manual: Boolean) {
        val self = currentCoroutineContext().job
        fun show(item: VoiceItem) {
            if (self.isActive) items[src.key] = item
        }
        suspend fun done(text: String) {
            if (src.persist) {
                withContext(NonCancellable + io) { texts.save(src.key, text) }
                // Deleted or signed out while it was being written.
                if (!self.isActive) return texts.drop(src.key)
            }
            show(VoiceItem(VoicePhase.Done, text = text))
        }
        var model: String? = null
        var lang: String? = null
        try {
            val saved = if (src.persist) withContext(io) { texts.load(src.key) } else null
            if (saved != null) return show(VoiceItem(VoicePhase.Done, text = saved))
            val find = findLanguage()
            var here = refreshStored()
            if (!manual && (here.isEmpty() || !hasHelpers(find))) return
            show(VoiceItem(VoicePhase.Working))
            if (manual) {
                model = HELPERS_ID
                show(VoiceItem(VoicePhase.Working, model = model))
                ensureHelpers(find)
                model = null
                show(VoiceItem(VoicePhase.Working))
            }
            val bytes = src.audio()
            val pcm = oneAtATime.withLock { withContext(io) { decode(bytes) } }
            val ui = appLang()
            val chosen: Model
            val code: String
            if (find) {
                code = oneAtATime.withLock { engine.detect(pcm, SpeechManifest.allLanguages(ui)) } ?: return done("")
                chosen = SpeechManifest.modelFor(code, here) ?: throw SpeechError(SpeechProblem.Failed)
            } else {
                val fixed = SpeechManifest.fixedChoice(ui, here)
                chosen = fixed.first
                code = fixed.second
            }
            lang = code
            if (chosen.id !in here) {
                if (!manual) return show(VoiceItem(VoicePhase.Error, problem = SpeechProblem.Other, model = chosen.id, lang = code))
                model = chosen.id
                show(VoiceItem(VoicePhase.Working, model = model, lang = code))
                downloadModel(chosen)
                here = refreshStored()
            }
            show(VoiceItem(VoicePhase.Working, lang = code))
            done(oneAtATime.withLock { engine.transcribe(pcm, chosen, code) })
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            show(VoiceItem(VoicePhase.Error, problem = (e as? SpeechError)?.problem ?: SpeechProblem.Failed, model = model, lang = lang))
        } finally {
            if (reading[src.key] === self) {
                reading.remove(src.key)
                // Gave up without anything to say: no spinner stays behind.
                if (items[src.key]?.phase == VoicePhase.Working) items.remove(src.key)
            }
        }
    }
}
