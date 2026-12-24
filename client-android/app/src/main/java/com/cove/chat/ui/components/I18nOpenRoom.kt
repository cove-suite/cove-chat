package com.cove.chat.ui.components

/*
 * The open room, in Persian, Arabic, Russian and Turkish. Same shape as [ScheduledFa]: English source text maps to
 * the translation.
 */

internal val OpenRoomFa: Map<String, String> = mapOf(
    "Open room" to "اتاق باز",
    "Nobody is here" to "کسی اینجا نیست",
    "{names} and {last}" to "{names} و {last}",
    "{names} and {n} more" to "{names} و {n} نفر دیگر",
    "Remove from the room" to "بیرون کردن از اتاق",
    "Remove {name} from the room?" to "{name} از اتاق بیرون شود؟",
    "They can come back in 5 minutes." to "پس از 5 دقیقه می‌تواند برگردد.",
    "You were removed from the open room." to "شما از اتاق باز بیرون شدید.",
    "The open room was switched off." to "اتاق باز خاموش شد.",
    "The open room is full." to "اتاق باز پر است.",
    "You can't join the open room right now." to "الان نمی‌توانید به اتاق باز بپیوندید.",
    "You can't remove someone with a higher role." to "نمی‌توانید کسی با نقش بالاتر را بیرون کنید.",
    "That person is no longer here." to "این شخص دیگر اینجا نیست.",
    "Couldn't remove them." to "بیرون کردن ممکن نشد.",
    "People in the room" to "تعداد افراد اتاق",
    "One call that everyone on this server can join" to "تماسی که همهٔ افراد این سرور می‌توانند به آن بپیوندند",
    "The most at the same time" to "بیشترین تعداد هم‌زمان"
)

internal val OpenRoomAr: Map<String, String> = mapOf(
    "Open room" to "الغرفة المفتوحة",
    "Nobody is here" to "لا أحد هنا",
    "{names} and {last}" to "{names} و{last}",
    "{names} and {n} more" to "{names} و{n} آخرون",
    "Remove from the room" to "إخراج من الغرفة",
    "Remove {name} from the room?" to "إخراج {name} من الغرفة؟",
    "They can come back in 5 minutes." to "يمكنه العودة بعد 5 دقائق.",
    "You were removed from the open room." to "أُخرجت من الغرفة المفتوحة.",
    "The open room was switched off." to "أُوقفت الغرفة المفتوحة.",
    "The open room is full." to "الغرفة المفتوحة ممتلئة.",
    "You can't join the open room right now." to "لا يمكنك الانضمام إلى الغرفة المفتوحة الآن.",
    "You can't remove someone with a higher role." to "لا يمكنك إخراج شخص دوره أعلى.",
    "That person is no longer here." to "لم يعد هذا الشخص هنا.",
    "Couldn't remove them." to "تعذّر الإخراج.",
    "People in the room" to "عدد الأشخاص في الغرفة",
    "One call that everyone on this server can join" to "مكالمة واحدة يمكن لكل من على هذا الخادم الانضمام إليها",
    "The most at the same time" to "أقصى عدد في الوقت نفسه"
)

internal val OpenRoomRu: Map<String, String> = mapOf(
    "Open room" to "Открытая комната",
    "Nobody is here" to "Здесь никого нет",
    "{names} and {last}" to "{names} и {last}",
    "{names} and {n} more" to "{names} и ещё {n}",
    "Remove from the room" to "Убрать из комнаты",
    "Remove {name} from the room?" to "Убрать {name} из комнаты?",
    "They can come back in 5 minutes." to "Вернуться можно будет через 5 минут.",
    "You were removed from the open room." to "Вас убрали из открытой комнаты.",
    "The open room was switched off." to "Открытую комнату выключили.",
    "The open room is full." to "В открытой комнате нет мест.",
    "You can't join the open room right now." to "Сейчас нельзя войти в открытую комнату.",
    "You can't remove someone with a higher role." to "Нельзя убрать человека с более высокой ролью.",
    "That person is no longer here." to "Этого человека здесь уже нет.",
    "Couldn't remove them." to "Не удалось убрать.",
    "People in the room" to "Мест в комнате",
    "One call that everyone on this server can join" to "Один звонок, к которому может присоединиться каждый на этом сервере",
    "The most at the same time" to "Сколько человек может быть одновременно"
)

internal val OpenRoomTr: Map<String, String> = mapOf(
    "Open room" to "Açık oda",
    "Nobody is here" to "Kimse yok",
    "{names} and {last}" to "{names} ve {last}",
    "{names} and {n} more" to "{names} ve {n} kişi daha",
    "Remove from the room" to "Odadan çıkar",
    "Remove {name} from the room?" to "{name} odadan çıkarılsın mı?",
    "They can come back in 5 minutes." to "5 dakika sonra geri gelebilir.",
    "You were removed from the open room." to "Açık odadan çıkarıldınız.",
    "The open room was switched off." to "Açık oda kapatıldı.",
    "The open room is full." to "Açık oda dolu.",
    "You can't join the open room right now." to "Şu anda açık odaya katılamazsınız.",
    "You can't remove someone with a higher role." to "Daha yüksek rolde birini çıkaramazsınız.",
    "That person is no longer here." to "Bu kişi artık burada değil.",
    "Couldn't remove them." to "Çıkarılamadı.",
    "People in the room" to "Odadaki kişi sayısı",
    "One call that everyone on this server can join" to "Bu sunucudaki herkesin katılabileceği tek bir arama",
    "The most at the same time" to "Aynı anda en fazla"
)

/** "1 person" / "3 people" above the room's call. */
internal val OpenRoomPatterns: List<Pattern> = listOf(
    localizedPattern(
        Regex("(\\d+) (?:person|people)"),
        { m -> "${m.groupValues[1]} نفر" },
        { m -> arCount(m.groupValues[1].toIntOrNull() ?: 100, "لا أحد", "شخص واحد", "شخصان", "أشخاص", "شخصًا", "شخص") },
        { m -> "${m.groupValues[1]} " + ruPlural(m.groupValues[1], "человек", "человека", "человек") },
        { m -> "${m.groupValues[1]} kişi" }
    )
)
