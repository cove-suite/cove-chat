package com.cove.chat.ui.screens

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.OpenableColumns
import android.util.LruCache
import com.cove.chat.data.model.FileMeta
import com.cove.chat.data.model.GroupFields
import com.cove.chat.data.outbox.OutboxIo
import com.cove.chat.data.outbox.Picked
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.max
import java.util.UUID

/** Small pictures for the boxes of the send window and of grouped messages, by file id (or uri while unsent). */
internal val tileCache = object : LruCache<String, Bitmap>(24 * 1024 * 1024) {
    override fun sizeOf(key: String, value: Bitmap) = value.byteCount
}

private const val TILE_PIXELS = 720

/** [bytes] decoded no larger than a box of the grid needs. */
internal fun decodeTile(bytes: ByteArray): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    var sample = 1
    while (max(bounds.outWidth, bounds.outHeight) / sample > TILE_PIXELS * 2) sample *= 2
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
}

internal fun turn(context: Context, uri: Uri, bmp: Bitmap): Bitmap {
    val degrees = runCatching {
        context.contentResolver.openInputStream(uri)?.use {
            when (android.media.ExifInterface(it).getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, 1)) {
                3 -> 180f
                6 -> 90f
                8 -> 270f
                else -> 0f
            }
        }
    }.getOrNull() ?: 0f
    if (degrees == 0f) return bmp
    return Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, android.graphics.Matrix().apply { postRotate(degrees) }, true)
}

/**
 * Name, size and (for a picture or video) a small still and its shape, read from [uri]. Null when it cannot be opened.
 * Blocking: call off the main thread.
 */
internal fun describePicked(context: Context, uri: Uri, asDocument: Boolean): Picked? = runCatching {
    val resolver = context.contentResolver
    val name = displayName(context, uri)
    var size = resolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) else null } ?: -1L
    if (size < 0) size = resolver.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: 0L
    val mime = resolveMime(resolver.getType(uri), name)
    var width = 0
    var height = 0
    val key = uri.toString()
    if (mime.startsWith("image/") && !mime.contains("svg") && size <= MAX_ATTACHMENT_BYTES) {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        var sample = 1
        while (max(bounds.outWidth, bounds.outHeight) / sample > TILE_PIXELS) sample *= 2
        val small = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) }
        if (small != null) {
            val shown = turn(context, uri, small)
            tileCache.put(key, shown)
            val turned = (shown.width > shown.height) != (small.width > small.height)
            width = if (turned) bounds.outHeight else bounds.outWidth
            height = if (turned) bounds.outWidth else bounds.outHeight
        }
    } else if (mime.startsWith("video/") && size <= MAX_ATTACHMENT_BYTES) {
        videoFacts(context, uri)?.let { v ->
            v.frame?.let { f ->
                val k = minOf(1f, TILE_PIXELS.toFloat() / max(f.width, f.height))
                tileCache.put(key, Bitmap.createScaledBitmap(f, max(1, (f.width * k).toInt()), max(1, (f.height * k).toInt()), true))
            }
            width = v.width ?: 0
            height = v.height ?: 0
        }
    } else resolver.openInputStream(uri)?.close()
    Picked(UUID.randomUUID().toString(), key, name, mime, size, asDocument, width, height)
}.getOrNull()

/** Reads, encrypts, uploads and sends for the [com.cove.chat.data.outbox.Outbox]. */
class AndroidOutboxIo(private val context: Context) : OutboxIo {
    override suspend fun upload(channelId: String, picked: Picked, onProgress: (Float) -> Unit): FileMeta = withContext(Dispatchers.IO) {
        val p = prepareAttachment(context, Uri.parse(picked.uri), asPhoto = !picked.asDocument)
        val meta = uploadPrepared(
            channelId, p.bytes, p.mime, p.name, "file", asDocument = p.asDocument, preview = p.preview, gif = p.gif,
            width = p.width, height = p.height, durationSec = p.durationSec,
            onProgress = { sent, total -> if (total > 0) onProgress(sent.toFloat() / total) }
        )
        // The box keeps the picture it already shows when the message takes the upload's place.
        tileCache.get(picked.uri)?.let { tileCache.put(meta.fileId, it) }
        meta
    }

    override suspend fun send(channelId: String, meta: FileMeta, replyToId: String?, mentions: MentionExtractor.Result, group: GroupFields?): Boolean =
        sendFileMeta(channelId, meta, replyToId = replyToId, mentions = mentions, group = group)
}
