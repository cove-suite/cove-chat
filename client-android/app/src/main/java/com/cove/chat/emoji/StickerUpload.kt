package com.cove.chat.emoji

import com.cove.chat.data.model.PackQuota

/** Rules for making your own stickers, the port of the web `sticker-upload.ts`, `pack-order.ts` and `pack-errors.ts`. */
object StickerUpload {
    /** The server reads at most this much of an upload (docs/packs-api.md). */
    const val MAX_UPLOAD_BYTES = 4 * 1024 * 1024
    const val MAX_PACK_NAME = 64
    val MIME_TYPES = listOf("image/png", "image/jpeg", "image/gif", "image/webp")

    enum class Problem(val message: String) {
        Type("Use a PNG, JPEG, GIF or WebP image."),
        TooLarge("That file is larger than 4 MB."),
        PackFull("This pack is full."),
        StorageFull("You have used all your sticker storage."),
        UploadsDisabled("Sticker uploads are turned off on this server."),
    }

    /** Why [size] bytes of [mime] cannot be added to a pack holding [inPack] stickers, or null when they can. */
    fun check(mime: String, size: Long, quota: PackQuota?, inPack: Int): Problem? = when {
        mime !in MIME_TYPES -> Problem.Type
        size > MAX_UPLOAD_BYTES -> Problem.TooLarge
        quota == null -> null
        !quota.userUploadsEnabled -> Problem.UploadsDisabled
        inPack >= quota.maxStickersPerPack -> Problem.PackFull
        quota.usedStorageBytes >= quota.maxStorageBytes -> Problem.StorageFull
        else -> null
    }

    /** Why another pack cannot be created, or null when it can. */
    fun createProblem(quota: PackQuota?): String? = when {
        quota == null -> null
        !quota.userUploadsEnabled -> Problem.UploadsDisabled.message
        quota.ownedPacks >= quota.maxPacks -> "You have reached the limit of sticker packs."
        else -> null
    }

    /** Animated GIF and WebP are sent untouched: cropping would flatten them. */
    fun isAnimated(bytes: ByteArray, mime: String): Boolean {
        fun at(i: Int) = bytes[i].toInt() and 0xFF
        if (mime == "image/gif") {
            var images = 0
            var i = 13
            while (i + 2 < bytes.size && images < 2) {
                if (at(i) == 0x21 && at(i + 1) == 0xF9 && at(i + 2) == 0x04) images++
                i++
            }
            return images > 1
        }
        if (mime != "image/webp" || bytes.size < 21) return false
        fun ascii(offset: Int, text: String) = text.indices.all { at(offset + it) == text[it].code }
        return ascii(0, "RIFF") && ascii(8, "WEBP") && ascii(12, "VP8X") && (at(20) and 0x02) != 0
    }

    /** A size scaled down to fit a square of side [box], without cropping or upscaling. */
    fun fitWithin(width: Int, height: Int, box: Int): Pair<Int, Int> {
        if (width <= box && height <= box) return width to height
        val scale = box.toDouble() / maxOf(width, height)
        return maxOf(1, Math.round(width * scale).toInt()) to maxOf(1, Math.round(height * scale).toInt())
    }

    /** [ids] with the element at [from] moved to [to]; out of range leaves the order as it was. */
    fun <T> moved(ids: List<T>, from: Int, to: Int): List<T> {
        if (from == to || from !in ids.indices || to !in ids.indices) return ids
        return ids.toMutableList().apply { add(to, removeAt(from)) }
    }

    private val errors = mapOf(
        "pack_not_found" to "That sticker pack no longer exists.",
        "pack_limit_reached" to "You have reached a sticker limit (packs, stickers per pack or storage).",
        "emoji_name_taken" to "Another emoji already uses that name.",
        "pack_uploads_disabled" to "The server administrator has turned off sticker uploads.",
        "image_invalid" to "That image cannot be used. Use a PNG, JPEG, GIF or WebP image that is not too large.",
        "sticker_invalid" to "That sticker could not be sent.",
        "payload_too_large" to "The file is too large.",
        "rate_limited" to "Too many requests. Please wait a moment.",
        "service_unavailable" to "The server is busy. Please try again shortly.",
        "forbidden" to "You are not allowed to do that.",
        "unauthorized" to "Please sign in again.",
    )

    /** The text for a failed pack request: the code's own message, else the server's, else a general one. */
    fun errorText(code: String?, status: Int?, serverMessage: String?): String =
        errors[code] ?: (if (status == 413) errors.getValue("payload_too_large") else null)
            ?: serverMessage?.takeIf { status != null && it.isNotBlank() } ?: "Something went wrong. Please try again."

    fun megabytes(bytes: Long): String = String.format(java.util.Locale.US, "%.1f MB", bytes / 1048576.0)
}
