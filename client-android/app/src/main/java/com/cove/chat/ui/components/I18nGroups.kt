package com.cove.chat.ui.components

/*
 * Files sent together, in Persian, Arabic, Russian and Turkish: the counted phrases ("4 photos") and the words of the
 * send window, the grouped message and its viewer.
 */

enum class GroupKind { Photo, Video, File }

/** "4 photos", "3 videos", "5 photos and videos", "3 files", in the app language. */
fun groupCount(kinds: Collection<GroupKind>, n: Int, lang: String = AppLanguage.code): String {
    val set = kinds.toSet()
    val what = when {
        set.isEmpty() || GroupKind.File in set -> 3
        set.size > 1 -> 2
        GroupKind.Video in set -> 1
        else -> 0
    }
    return when (lang) {
        "fa" -> "$n " + listOf("عکس", "ویدیو", if (n == 1) "عکس یا ویدیو" else "عکس و ویدیو", "فایل")[what]
        "ar" -> when (what) {
            0 -> arCount(n, "0 صورة", "صورة واحدة", "صورتان", "صور", "صورة", "صورة")
            1 -> arCount(n, "0 فيديو", "فيديو واحد", "فيديوهان", "فيديوهات", "فيديو", "فيديو")
            2 -> arCount(n, "0 صورة وفيديو", "صورة أو فيديو", "صورة وفيديو", "صور وفيديوهات", "صورة وفيديو", "صورة وفيديو")
            else -> arCount(n, "0 ملف", "ملف واحد", "ملفان", "ملفات", "ملفًا", "ملف")
        }
        "ru" -> "$n " + when (what) {
            0 -> "фото"
            1 -> "видео"
            2 -> if (ruPlural("$n", "1", "2", "5") == "1") "фото или видео" else "фото и видео"
            else -> ruPlural("$n", "файл", "файла", "файлов")
        }
        "tr" -> "$n " + listOf("fotoğraf", "video", if (n == 1) "fotoğraf veya video" else "fotoğraf ve video", "dosya")[what]
        else -> when (what) {
            0 -> if (n == 1) "1 photo" else "$n photos"
            1 -> if (n == 1) "1 video" else "$n videos"
            2 -> if (n == 1) "1 photo or video" else "$n photos and videos"
            else -> if (n == 1) "1 file" else "$n files"
        }
    }
}

/** The preview of a whole group: the count, then the caption if there is one. */
fun groupLabel(kinds: Collection<GroupKind>, n: Int, caption: String, lang: String = AppLanguage.code): String {
    val what = groupCount(kinds, n, lang)
    if (caption.isBlank()) return what
    return what + (if (lang == "fa" || lang == "ar") "، " else ", ") + isolate(caption)
}

private val GROUP_WORDS: Map<String, List<String>> = mapOf(
    //                            fa, ar, ru, tr
    "Send {what}" to listOf("ارسال {what}", "إرسال {what}", "Отправить {what}", "{what} gönder"),
    "Send {what} as files" to listOf("ارسال {what} به‌صورت فایل", "إرسال {what} كملفات", "Отправить {what} файлами", "{what} dosya olarak gönder"),
    "Send files" to listOf("ارسال فایل‌ها", "إرسال الملفات", "Отправить файлы", "Dosyaları gönder"),
    "Send as one message" to listOf("ارسال در یک پیام", "إرسال في رسالة واحدة", "Одним сообщением", "Tek mesaj olarak gönder"),
    "Add a caption" to listOf("افزودن توضیح", "أضف تعليقًا", "Добавить подпись", "Açıklama ekle"),
    "Too large and left out (limit {size} MB): {names}" to listOf(
        "این فایل‌ها بزرگ‌تر از حد مجاز ({size} مگابایت) بودند و کنار گذاشته شدند: {names}",
        "ملفات أكبر من الحد ({size} ميغابايت) ولم تُضف: {names}",
        "Слишком большие, не добавлены (до {size} МБ): {names}",
        "Çok büyük olduğu için eklenmedi (sınır {size} MB): {names}"
    ),
    "Remove {name}" to listOf("حذف {name}", "إزالة {name}", "Убрать {name}", "{name} dosyasını kaldır"),
    "Move earlier" to listOf("بردن به قبل", "نقل إلى الأمام", "Передвинуть раньше", "Öne al"),
    "Move later" to listOf("بردن به بعد", "نقل إلى الخلف", "Передвинуть позже", "Sona al"),
    "Sending {name}" to listOf("در حال ارسال {name}", "جارٍ إرسال {name}", "Отправляется {name}", "{name} gönderiliyor"),
    "Could not send {name}" to listOf("ارسال {name} انجام نشد", "تعذّر إرسال {name}", "Не удалось отправить {name}", "{name} gönderilemedi"),
    "Retry {name}" to listOf("تلاش دوباره برای {name}", "إعادة محاولة {name}", "Повторить: {name}", "{name} için yeniden dene"),
    "Open {name}" to listOf("باز کردن {name}", "فتح {name}", "Открыть {name}", "{name} dosyasını aç"),
    "Play {name}" to listOf("پخش {name}", "تشغيل {name}", "Воспроизвести {name}", "{name} dosyasını oynat"),
    "Delete this file?" to listOf("این فایل حذف شود؟", "حذف هذا الملف؟", "Удалить этот файл?", "Bu dosya silinsin mi?"),
    "Delete this message and its files?" to listOf("این پیام و فایل‌هایش حذف شوند؟", "حذف هذه الرسالة وملفاتها؟", "Удалить это сообщение и его файлы?", "Bu mesaj ve dosyaları silinsin mi?"),
    "Remove the file that was not sent?" to listOf("فایلی که ارسال نشد حذف شود؟", "إزالة الملف الذي لم يُرسل؟", "Убрать неотправленный файл?", "Gönderilemeyen dosya kaldırılsın mı?"),
    "Send to…" to listOf("ارسال به…", "إرسال إلى…", "Отправить в…", "Şuraya gönder…"),
    "You can't send files in this chat." to listOf("در این گفتگو نمی‌توانید فایل بفرستید.", "لا يمكنك إرسال ملفات في هذه المحادثة.", "В этот чат нельзя отправлять файлы.", "Bu sohbete dosya gönderemezsiniz."),
    "Couldn't open the shared files." to listOf("باز کردن فایل‌های هم‌رسانی‌شده ممکن نشد.", "تعذّر فتح الملفات المشاركة.", "Не удалось открыть переданные файлы.", "Paylaşılan dosyalar açılamadı."),
    "File saved" to listOf("فایل ذخیره شد", "تم حفظ الملف", "Файл сохранён", "Dosya kaydedildi"),
    "Couldn't save the file." to listOf("ذخیرهٔ فایل ممکن نشد.", "تعذّر حفظ الملف.", "Не удалось сохранить файл.", "Dosya kaydedilemedi.")
)

private fun groupWords(column: Int): Map<String, String> = GROUP_WORDS.mapValues { it.value[column] }

internal val GroupsFa: Map<String, String> = groupWords(0)
internal val GroupsAr: Map<String, String> = groupWords(1)
internal val GroupsRu: Map<String, String> = groupWords(2)
internal val GroupsTr: Map<String, String> = groupWords(3)
