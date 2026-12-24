package com.cove.chat.ui.components

/** When something may move. Only changes that happen while you look at them do. */
object MotionRules {
    /** A list that has only just appeared fills in (history, read state) without moving. */
    const val SETTLE_MS = 1500L

    /**
     * Whether a message that arrives live, or that you send, rises into place. Not while the chat is still opening or
     * loading, nor while you are reading further up or looking at a search hit or a jumped-to message.
     */
    fun messageMoves(chatPlaced: Boolean, historyFresh: Boolean, atBottom: Boolean, jumping: Boolean): Boolean =
        chatPlaced && historyFresh && atBottom && !jumping

    /**
     * The one chat row that moved, appeared or left, so the rows may glide to the new order; null when nothing did or
     * the list was replaced wholesale (first load, reconnect) and should just appear.
     */
    fun movedRow(before: List<String>, after: List<String>): String? {
        if (before.isEmpty() || before == after) return null
        val at = (0 until maxOf(before.size, after.size)).first { before.getOrNull(it) != after.getOrNull(it) }
        return listOfNotNull(after.getOrNull(at), before.getOrNull(at)).firstOrNull { id -> before.filter { it != id } == after.filter { it != id } }
    }

    fun settled(shownForMs: Long): Boolean = shownForMs >= SETTLE_MS
}
