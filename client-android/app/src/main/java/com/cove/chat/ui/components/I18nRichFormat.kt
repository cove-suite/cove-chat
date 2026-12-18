package com.cove.chat.ui.components

/*
 * Text of code blocks and formulas (the "Show all N lines" row and the long-formula hint) in Persian, Arabic, Russian
 * and Turkish. Same shape as [SavedFa]: English source text maps to the translation. `%d` is replaced by the count.
 */

internal val RichFormatFa: Map<String, String> = mapOf(
    "Show all %d lines" to "نمایش هر %d خط",
    "Show less" to "نمایش کمتر",
    "Code" to "کد",
)

internal val RichFormatAr: Map<String, String> = mapOf(
    "Show all %d lines" to "عرض كل %d أسطر",
    "Show less" to "عرض أقل",
    "Code" to "شيفرة",
)

internal val RichFormatRu: Map<String, String> = mapOf(
    "Show all %d lines" to "Показать все строки (%d)",
    "Show less" to "Свернуть",
    "Code" to "Код",
)

internal val RichFormatTr: Map<String, String> = mapOf(
    "Show all %d lines" to "Tüm %d satırı göster",
    "Show less" to "Daha az göster",
    "Code" to "Kod",
)
