package com.cove.chat.data.model

import com.cove.chat.crypto.CryptoManager
import com.cove.chat.ui.components.GroupKind
import kotlinx.serialization.json.Json

private val metaJson = Json { ignoreUnknownKeys = true }

/** Parses the decrypted JSON body of a `file` message; null when it isn't valid file metadata. */
fun Message.fileMeta(): FileMeta? {
    if (type != "file" && type != "voice" && type != "video") return null
    return parseFileMeta(CryptoManager.decryptMessage(channelId, ciphertext, nonce))
}

fun parseFileMeta(raw: String): FileMeta? = runCatching { metaJson.decodeFromString<FileMeta>(raw) }.getOrNull()

/** Preview wording of a `file` message: a GIF says "GIF", other images "Sent a photo", anything else names the file. */
fun filePreviewText(meta: FileMeta?): String = when {
    meta == null -> "Sent a file"
    !meta.caption.isNullOrBlank() -> com.cove.chat.ui.components.plainPreview(meta.caption)
    meta.gif == true -> "GIF"
    meta.mime.startsWith("image/") -> "Sent a photo"
    else -> "Sent a file: ${meta.name}"
}

fun groupKind(meta: FileMeta?): GroupKind {
    val mime = meta?.mime.orEmpty()
    return when {
        meta == null || meta.asDocument == true -> GroupKind.File
        mime.startsWith("video/") -> GroupKind.Video
        mime.startsWith("image/") -> GroupKind.Photo
        else -> GroupKind.File
    }
}

/**
 * "4 photos, caption" for the group whose loaded parts are [parts] (in sending order). With one part in hand (a pin),
 * the number sent is all there is to go by.
 */
fun groupPreviewText(parts: List<Message>, meta: (Message) -> FileMeta? = { it.fileMeta() }): String {
    val metas = parts.map(meta)
    val n = if (parts.size > 1) parts.size else parts.firstOrNull()?.groupSize ?: 1
    val caption = metas.firstNotNullOfOrNull { it?.caption?.takeIf(String::isNotBlank) }.orEmpty()
    return com.cove.chat.ui.components.groupLabel(metas.map(::groupKind), n, com.cove.chat.ui.components.plainPreview(caption))
}

/** The typed text as it was sent: for the bubble, copy, edit and the search index. Anything else uses [previewText]. */
fun Message.sourceText(): String = CryptoManager.decryptMessage(channelId, ciphertext, nonce)

/** One-line description of a message for notifications and list previews (decrypts client-side). */
fun Message.previewText(): String = if (isGrouped) groupPreviewText(GroupMemory.parts(this)) else when (type) {
    "text" -> com.cove.chat.ui.components.plainPreview(sourceText())
    // A bot message is JSON ({text, buttons}); previews show its text.
    "bot" -> com.cove.chat.bots.BotLogic.preview(CryptoManager.decryptMessage(channelId, ciphertext, nonce)).ifBlank { "Sent a bot message" }
    "file" -> filePreviewText(fileMeta())
    "voice" -> "Sent a voice message"
    "video" -> "Sent a video message"
    "invite" -> "Sent an invitation"
    "sticker" -> "Sent a sticker"
    "poll" -> com.cove.chat.polls.PollLogic.previewText(CryptoManager.decryptMessage(channelId, ciphertext, nonce))
    "location" -> com.cove.chat.location.LocationLogic.previewText(CryptoManager.decryptMessage(channelId, ciphertext, nonce))
    "contact" -> com.cove.chat.contacts.ContactLogic.previewText(CryptoManager.decryptMessage(channelId, ciphertext, nonce))
    "sos" -> com.cove.chat.sos.SosLogic.previewText(CryptoManager.decryptMessage(channelId, ciphertext, nonce))
    // The body only says which message it is about, so it is never shown as it is.
    "reminder" -> "Reminder"
    else -> "Sent a $type"
}
