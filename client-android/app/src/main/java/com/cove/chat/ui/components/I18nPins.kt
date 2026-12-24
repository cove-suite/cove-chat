package com.cove.chat.ui.components

/*
 * Pinned messages: the Pin / Unpin action, the pinned bar and its list, the "X pinned a message" line and the
 * channel setting, in Persian, Arabic, Russian and Turkish. Same shape as [ReactionsFa]: English source text maps to
 * the translation; the counters and the event line are patterns at the bottom. The wording matches client-web.
 */

internal val PinsFa: Map<String, String> = mapOf(
    "Pinned message" to "پیام سنجاق‌شده",
    "All pinned messages" to "همهٔ پیام‌های سنجاق‌شده",
    "Go to pinned message" to "رفتن به پیام سنجاق‌شده",
    "No pinned messages" to "پیام سنجاق‌شده‌ای وجود ندارد",
    "Members can pin messages" to "اعضا می‌توانند پیام سنجاق کنند",
    "Let every member pin and unpin messages. Admins can always pin." to "به همهٔ اعضا اجازه دهید پیام‌ها را سنجاق کنند یا سنجاقشان را بردارند. مدیران همیشه می‌توانند سنجاق کنند."
)

internal val PinsAr: Map<String, String> = mapOf(
    "Pinned message" to "رسالة مثبّتة",
    "All pinned messages" to "كل الرسائل المثبّتة",
    "Go to pinned message" to "الانتقال إلى الرسالة المثبّتة",
    "No pinned messages" to "لا توجد رسائل مثبّتة",
    "Members can pin messages" to "يمكن للأعضاء تثبيت الرسائل",
    "Let every member pin and unpin messages. Admins can always pin." to "اسمح لكل الأعضاء بتثبيت الرسائل وإلغاء تثبيتها. يمكن للمشرفين التثبيت دائماً."
)

internal val PinsRu: Map<String, String> = mapOf(
    "Pinned message" to "Закреплённое сообщение",
    "All pinned messages" to "Все закреплённые сообщения",
    "Go to pinned message" to "Перейти к закреплённому сообщению",
    "No pinned messages" to "Нет закреплённых сообщений",
    "Members can pin messages" to "Участники могут закреплять сообщения",
    "Let every member pin and unpin messages. Admins can always pin." to "Разрешить всем участникам закреплять и откреплять сообщения. Администраторы могут закреплять всегда."
)

internal val PinsTr: Map<String, String> = mapOf(
    "Pinned message" to "Sabitlenmiş mesaj",
    "All pinned messages" to "Tüm sabitlenmiş mesajlar",
    "Go to pinned message" to "Sabitlenmiş mesaja git",
    "No pinned messages" to "Sabitlenmiş mesaj yok",
    "Members can pin messages" to "Üyeler mesaj sabitleyebilir",
    "Let every member pin and unpin messages. Admins can always pin." to "Tüm üyelerin mesaj sabitlemesine ve kaldırmasına izin verin. Yöneticiler her zaman sabitleyebilir."
)

/** The bar's counter, the list's heading and "Alice pinned a message" (the line in the chat). */
internal val PinsPatterns = listOf(
    localizedPattern(
        Regex("Pinned message (\\d+) of (\\d+)"),
        { "پیام سنجاق‌شدهٔ ${it.groupValues[1]} از ${it.groupValues[2]}" },
        { "رسالة مثبّتة ${it.groupValues[1]} من ${it.groupValues[2]}" },
        { "Закреплённое сообщение ${it.groupValues[1]} из ${it.groupValues[2]}" },
        { "Sabitlenmiş mesaj ${it.groupValues[1]}/${it.groupValues[2]}" }
    ),
    localizedPattern(
        Regex("(\\d+) pinned messages?"),
        { "${it.groupValues[1]} پیام سنجاق‌شده" },
        {
            val n = it.groupValues[1].toIntOrNull() ?: 100
            arCount(n, "$n رسالة مثبّتة", "رسالة مثبّتة واحدة", "رسالتان مثبّتتان", "رسائل مثبّتة", "رسالة مثبّتة", "رسالة مثبّتة")
        },
        { val n = it.groupValues[1]; "$n " + ruPlural(n, "закреплённое сообщение", "закреплённых сообщения", "закреплённых сообщений") },
        { "${it.groupValues[1]} sabitlenmiş mesaj" }
    ),
    localizedPattern(
        Regex("(.+) pinned a message"),
        { "${it.groupValues[1]} یک پیام را سنجاق کرد" },
        { "ثبّت ${it.groupValues[1]} رسالة" },
        { "${it.groupValues[1]} закрепил(а) сообщение" },
        { "${it.groupValues[1]} bir mesajı sabitledi" }
    )
)
