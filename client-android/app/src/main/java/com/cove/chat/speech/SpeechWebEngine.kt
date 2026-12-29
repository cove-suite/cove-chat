package com.cove.chat.speech

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.ConcurrentHashMap
import java.util.zip.GZIPInputStream
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject

/** A made-up origin: nothing resolves it, and every request for it is answered from the app. */
private const val HOST = "speech.cove.invalid"
private const val ORIGIN = "https://$HOST"
private const val CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; " +
    "base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

/** The engine holds about 120 MB; a short rest closes it. */
private const val IDLE_MS = 30_000L
private const val LOAD_MS = 30_000L
private const val JOB_MS = 10 * 60_000L

/**
 * TinyASR's WebAssembly in a hidden WebView, inside a Worker (`assets/speech`). The page has no network: whatever it
 * asks for is served here from the app's assets, the downloaded models and the audio in memory, or refused. It talks
 * over a message port handed to this page only. Call on the main thread; [scope] must be on it too.
 */
class SpeechWebEngine(
    private val context: Context,
    private val scope: CoroutineScope,
    private val store: ModelStore,
    private val onNoSimd: () -> Unit
) : SpeechEngine {
    private val mutex = Mutex()
    private var web: WebView? = null
    private var port: WebMessagePort? = null
    private var ready: CompletableDeferred<Unit>? = null
    private var reply: CompletableDeferred<String?>? = null
    private var idle: Job? = null
    private var seq = 0
    private val audio = ConcurrentHashMap<String, ByteArray>()

    override suspend fun detect(pcm: FloatArray, candidates: List<String>): String? = run(pcm) {
        put("type", "detect")
        put("candidates", JSONArray(candidates))
        put("lid", url(SpeechManifest.LID))
        put("vad", url(SpeechManifest.VAD))
    }

    override suspend fun transcribe(pcm: FloatArray, model: Model, lang: String): String = run(pcm) {
        put("type", "transcribe")
        put("lang", lang)
        put("model", url(model.data))
        put("vad", url(SpeechManifest.VAD))
        put("para", url(SpeechManifest.PARA))
    }.orEmpty()

    private fun url(f: ModelFile) = "/files/${f.file}"

    private suspend fun run(pcm: FloatArray, job: JSONObject.() -> Unit): String? = mutex.withLock {
        idle?.cancel()
        val id = ++seq
        val path = "/audio/$id"
        var ok = false
        try {
            audio[path] = ByteBuffer.allocate(pcm.size * 4).order(ByteOrder.LITTLE_ENDIAN).also { it.asFloatBuffer().put(pcm) }.array()
            open()
            val answer = CompletableDeferred<String?>()
            reply = answer
            port!!.postMessage(WebMessage(JSONObject().apply { put("id", id); put("audio", path); job() }.toString()))
            val result = withTimeout(JOB_MS) { answer.await() }
            ok = true
            result
        } catch (e: kotlinx.coroutines.TimeoutCancellationException) {
            throw SpeechError(SpeechProblem.Failed, e)
        } finally {
            audio.remove(path)
            reply = null
            // A failed or cancelled job leaves the engine in an unknown state: start clean next time.
            if (ok) idle = scope.launch { delay(IDLE_MS); close() } else close()
        }
    }

    private fun close() {
        port?.runCatching { close() }
        port = null
        ready = null
        web?.runCatching { destroy() }
        web = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    private suspend fun open() {
        if (web != null && ready?.isCompleted == true) return
        close()
        val loaded = CompletableDeferred<Unit>()
        ready = loaded
        val view = WebView(context.applicationContext)
        web = view
        view.settings.apply {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            @Suppress("DEPRECATION")
            allowFileAccessFromFileURLs = false
            @Suppress("DEPRECATION")
            allowUniversalAccessFromFileURLs = false
            domStorageEnabled = false
            setGeolocationEnabled(false)
            cacheMode = WebSettings.LOAD_NO_CACHE
            safeBrowsingEnabled = false
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse = serve(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true

            override fun onPageFinished(view: WebView, url: String) {
                if (view !== web || port != null) return
                val (mine, theirs) = view.createWebMessageChannel()
                port = mine
                mine.setWebMessageCallback(object : WebMessagePort.WebMessageCallback() {
                    override fun onMessage(p: WebMessagePort, message: WebMessage) = receive(message.data)
                })
                view.postWebMessage(WebMessage("port", arrayOf(theirs)), Uri.parse(ORIGIN))
            }

            // The page's process was killed, most likely for memory: fail the job instead of taking the app along.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                loaded.completeExceptionally(SpeechError(SpeechProblem.Failed))
                reply?.completeExceptionally(SpeechError(SpeechProblem.Failed))
                if (view === web) close()
                return true
            }
        }
        view.loadUrl("$ORIGIN/engine.html")
        try {
            withTimeout(LOAD_MS) { loaded.await() }
        } catch (e: kotlinx.coroutines.TimeoutCancellationException) {
            throw SpeechError(SpeechProblem.Failed, e)
        }
    }

    private fun receive(data: String) {
        val o = runCatching { JSONObject(data) }.getOrNull() ?: return
        if (o.has("ready")) {
            if (o.optBoolean("simd")) ready?.complete(Unit) else {
                onNoSimd()
                ready?.completeExceptionally(SpeechError(SpeechProblem.Failed))
            }
            return
        }
        if (o.optInt("id") != seq) return
        if (o.optBoolean("ok")) reply?.complete(if (o.isNull("result")) null else o.optString("result"))
        else {
            android.util.Log.e("Speech", "engine: ${o.optString("error")}")
            reply?.completeExceptionally(SpeechError(SpeechProblem.Failed))
        }
    }

    /** Answers one request of the page; runs off the main thread. Anything not listed is refused. */
    private fun serve(uri: Uri): WebResourceResponse {
        val path = uri.path.orEmpty()
        val found: Pair<String, InputStream>? = if (uri.scheme != "https" || uri.host != HOST) null else runCatching {
            val name = path.removePrefix("/")
            when {
                name == "engine.html" -> "text/html" to asset(name)
                name == "host.js" || name == "worker.js" || name == "engine.js" -> "text/javascript" to asset(name)
                name == "tinyasr.wasm" || name == "tinyasr-relaxed.wasm" -> "application/wasm" to asset(name)
                path.startsWith("/files/") -> {
                    val file = (SpeechManifest.HELPERS + SpeechManifest.MODELS.map { it.data }).first { url(it) == path }
                    "application/octet-stream" to GZIPInputStream(store.file(file).inputStream(), 64 * 1024)
                }
                else -> audio[path]?.let { "application/octet-stream" to it.inputStream() }
            }
        }.getOrNull()
        val headers = mapOf("Content-Security-Policy" to CSP, "X-Content-Type-Options" to "nosniff", "Cache-Control" to "no-store")
        return if (found == null) WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", headers, ByteArray(0).inputStream())
        else WebResourceResponse(found.first, if (found.first.startsWith("text/")) "utf-8" else null, 200, "OK", headers, found.second)
    }

    private fun asset(name: String): InputStream = context.assets.open("speech/$name")
}
