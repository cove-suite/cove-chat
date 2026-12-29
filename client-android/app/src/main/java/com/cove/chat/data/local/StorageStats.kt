package com.cove.chat.data.local

import com.cove.chat.ui.components.ruPlural
import java.io.File

/** What Settings > Data & Storage can clear, by kind, like the web `StorageTab`. */
enum class StorageCategory { Images, Videos, Voices, Files, Messages }

data class StorageUse(val count: Int = 0, val bytes: Long = 0)

/**
 * Sorts what `cacheDir` holds into the web's kinds. Maps have their own card and downloaded updates are not the user's
 * data, so both are left out. The message cache (`cove/`) counts the messages saved for a cold start.
 */
object StorageStats {
    private val images = setOf("png", "jpg", "jpeg", "webp", "gif", "bmp", "heic", "heif", "svg", "avif")
    private val videos = setOf("mp4", "webm", "mov", "mkv", "avi", "3gp", "m4v")
    private val audio = setOf("m4a", "mp3", "ogg", "opus", "wav", "aac", "flac", "oga")

    /** The kind of the file at [path] (relative to `cacheDir`, `/` separated), or null when it is not listed. */
    fun categoryOf(path: String): StorageCategory? {
        val top = path.substringBefore('/', "")
        val name = path.substringAfterLast('/')
        val ext = name.substringAfterLast('.', "").lowercase()
        return when {
            top == "maps" || top == "updates" -> null
            top == "cove" -> StorageCategory.Messages
            // Emoji and sticker art, saved under a hash with no extension.
            top == "media" -> StorageCategory.Images
            name.startsWith("voice_") -> StorageCategory.Voices
            ext in images -> StorageCategory.Images
            ext in videos -> StorageCategory.Videos
            ext in audio -> StorageCategory.Voices
            else -> StorageCategory.Files
        }
    }

    private fun files(root: File): Sequence<Pair<File, StorageCategory>> =
        root.walkTopDown().filter { it.isFile }.mapNotNull { f ->
            categoryOf(f.relativeTo(root).invariantSeparatorsPath)?.let { f to it }
        }

    /** Sizes per kind. [messagesIn] says how many messages one file of the message cache holds. Blocking. */
    fun read(root: File, messagesIn: (File) -> Int = { 0 }): Map<StorageCategory, StorageUse> {
        val out = StorageCategory.entries.associateWith { StorageUse() }.toMutableMap()
        for ((file, kind) in files(root)) {
            val n = if (kind == StorageCategory.Messages) messagesIn(file) else 1
            val was = out.getValue(kind)
            out[kind] = StorageUse(was.count + n, was.bytes + file.length())
        }
        return out
    }

    /** Deletes the files of [kinds]; folders stay, so what writes into them keeps working. Blocking. */
    fun clear(root: File, kinds: Set<StorageCategory>) {
        files(root).filter { it.second in kinds }.toList().forEach { it.first.delete() }
    }

    /** "3 files", "1 voice note", "5 messages" in the app language. */
    fun countLabel(kind: StorageCategory?, n: Int, lang: String): String {
        val one = n == 1
        fun ar(o: String, two: String, few: String, many: String) =
            com.cove.chat.ui.components.arCount(n, "0 $many", o, two, few, many, many)
        return when (kind) {
            StorageCategory.Voices -> when (lang) {
                "fa" -> "$n پیام صوتی"
                "ar" -> ar("رسالة صوتية واحدة", "رسالتان صوتيتان", "رسائل صوتية", "رسالة صوتية")
                "ru" -> "$n " + ruPlural(n.toString(), "голосовое сообщение", "голосовых сообщения", "голосовых сообщений")
                "tr" -> "$n sesli mesaj"
                else -> "$n voice " + if (one) "note" else "notes"
            }
            StorageCategory.Messages -> when (lang) {
                "fa" -> "$n پیام"
                "ar" -> ar("رسالة واحدة", "رسالتان", "رسائل", "رسالة")
                "ru" -> "$n " + ruPlural(n.toString(), "сообщение", "сообщения", "сообщений")
                "tr" -> "$n mesaj"
                else -> "$n " + if (one) "message" else "messages"
            }
            else -> when (lang) {
                "fa" -> "$n پرونده"
                "ar" -> ar("ملف واحد", "ملفان", "ملفات", "ملفًا")
                "ru" -> "$n " + ruPlural(n.toString(), "файл", "файла", "файлов")
                "tr" -> "$n dosya"
                else -> "$n " + if (one) "file" else "files"
            }
        }
    }
}
