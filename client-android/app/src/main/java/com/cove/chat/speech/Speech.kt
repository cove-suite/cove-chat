package com.cove.chat.speech

import android.content.Context
import android.webkit.WebSettings
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.cove.chat.CoveApp
import com.cove.chat.ui.components.AppLanguage
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/** The app's one speech to text, built on first use: nothing here runs at app start. */
object Speech {
    /** WebAssembly SIMD and the page's content policy need this Chromium at least. */
    private const val MIN_WEBVIEW = 97

    private val scope by lazy { CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate) }
    private var built: SpeechController? = null
    private var asked = false

    /** Null until [check] has looked; false where the WebView is missing or too old. */
    var supported by mutableStateOf<Boolean?>(null)
        private set

    private fun texts(context: Context) = VoiceTexts { File(context.cacheDir, "cove/voice-text") }

    fun modelsRoot(context: Context) = File(context.noBackupFilesDir, "speech")

    val controller: SpeechController
        get() = built ?: run {
            val app = CoveApp.instance
            val store = ModelStore(modelsRoot(app))
            SpeechController(
                store, texts(app),
                SpeechWebEngine(app, scope, store) {
                    app.preferencesManager.voiceTextNoSimd = userAgent(app)
                    supported = false
                },
                ::decodeTo16k,
                findLanguage = { app.preferencesManager.voiceTextFind },
                appLang = { AppLanguage.code },
                scope = scope, io = Dispatchers.IO
            ).also { built = it }
        }

    private fun userAgent(context: Context) = runCatching { WebSettings.getDefaultUserAgent(context) }.getOrDefault("")

    /** The Chromium major version in a WebView's user agent meets what the engine needs. */
    fun runsOn(userAgent: String): Boolean =
        (Regex("Chrome/(\\d+)").find(userAgent)?.groupValues?.get(1)?.toIntOrNull() ?: 0) >= MIN_WEBVIEW

    /** Looks once, off the main thread (asking the WebView loads it), when a screen first needs to know. */
    fun check(context: Context) {
        if (asked) return
        asked = true
        val app = context.applicationContext
        scope.launch(Dispatchers.IO) {
            val agent = userAgent(app)
            supported = runsOn(agent) && CoveApp.instance.preferencesManager.voiceTextNoSimd != agent
        }
    }

    fun messageDeleted(id: String) {
        runCatching {
            built?.let { scope.launch { it.forget(id) } }
            texts(CoveApp.instance).drop(id)
        }
    }

    /** Drops what is held for messages that only live in memory (Whisper), except those [keep] names. */
    fun forgetUnsaved(prefix: String, keep: Set<String> = emptySet()) {
        built?.forgetWhere { it.startsWith(prefix) && it.removePrefix(prefix) !in keep }
    }

    /** Texts cleared from storage, or the account signed out. */
    fun clearTexts() {
        runCatching {
            built?.let { scope.launch { it.forgetWhere { true } } }
            texts(CoveApp.instance).clear()
        }
    }
}
