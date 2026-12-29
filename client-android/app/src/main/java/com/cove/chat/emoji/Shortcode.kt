package com.cove.chat.emoji

import com.cove.chat.data.model.CustomEmojiItem

/** `:name` suggestions while typing, the port of the web `shortcode-autocomplete.ts`. The caret is taken to be at the end. */
object Shortcode {
    /** Characters typed after the colon before the list opens, so ":)" and "10:30" do not trigger it. */
    private const val MIN_QUERY = 2
    private val PATTERN = Regex("(?:^|\\s):([a-z0-9_]{0,32})$")

    /** What follows the colon the user is typing, or null. */
    fun query(text: String): String? = PATTERN.find(text)?.groupValues?.get(1)?.takeIf { it.length >= MIN_QUERY }

    /** Replaces the typed `:query` with `:name: `. */
    fun apply(text: String, name: String): String {
        val q = query(text) ?: return text
        return text.dropLast(q.length + 1) + ":$name: "
    }

    /** Names starting with [query] first, then names containing it, each alphabetical. */
    fun filter(items: List<CustomEmojiItem>, query: String, limit: Int = 8): List<CustomEmojiItem> {
        val q = query.lowercase()
        val (starts, rest) = items.filter { q in it.name }.sortedBy { it.name }.partition { it.name.startsWith(q) }
        return (starts + rest).take(limit)
    }
}
