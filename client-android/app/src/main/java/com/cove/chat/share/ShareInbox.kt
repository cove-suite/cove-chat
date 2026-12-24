package com.cove.chat.share

import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** What another app shared with Cove, until a chat is chosen and takes it. */
object ShareInbox {
    class Shared(val uris: List<Uri>, val text: String)

    var shared by mutableStateOf<Shared?>(null)
        private set

    /** The chat picked for [shared]. */
    var target by mutableStateOf<String?>(null)

    fun isShare(intent: Intent?): Boolean = intent?.action == Intent.ACTION_SEND || intent?.action == Intent.ACTION_SEND_MULTIPLE

    fun receive(intent: Intent, packageName: String) {
        @Suppress("DEPRECATION")
        val streams: List<Uri> = if (intent.action == Intent.ACTION_SEND_MULTIPLE) intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
        else listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
        val uris = streams.filter { allowed(it.scheme, it.authority, packageName) }
        val text = if (streams.isEmpty()) intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString().orEmpty().trim() else ""
        if (uris.isEmpty() && text.isEmpty()) return
        target = null
        shared = Shared(uris, text)
    }

    /**
     * Only content another app's provider serves: a `file:` path or one of Cove's own providers would let an app make
     * Cove send its own private files.
     */
    fun allowed(scheme: String?, authority: String?, packageName: String): Boolean =
        scheme == "content" && !authority.isNullOrEmpty() && !authority.substringAfter('@').startsWith(packageName)

    fun clear() {
        shared = null
        target = null
    }
}
