package com.cove.chat.speech

import java.io.File

/**
 * Voice texts kept next to the message cache, in app-private `cacheDir/cove` like the decrypted message bodies: they
 * go with the message, with "Cached Messages" or "Voice Notes" in storage, and on sign-out. Any failure behaves as
 * "not kept".
 */
class VoiceTexts(private val dir: () -> File) {
    private fun file(id: String) = File(dir(), id.filter { it.isLetterOrDigit() || it == '-' || it == '_' }.take(80))

    /** Null when not kept; empty means nobody speaks. */
    fun load(id: String): String? = runCatching { file(id).takeIf { it.isFile }?.readText() }.getOrNull()

    fun save(id: String, text: String) {
        runCatching { dir().mkdirs(); file(id).writeText(text) }
    }

    fun drop(id: String) {
        runCatching { file(id).delete() }
    }

    fun clear() {
        runCatching { dir().deleteRecursively() }
    }
}
