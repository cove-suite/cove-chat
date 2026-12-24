package com.cove.chat.notify

import com.cove.chat.data.model.Channel
import com.cove.chat.ui.screens.ChatListLogic

/**
 * What the launcher's unread number counts, the same rule as the web and desktop apps: unread messages in chats that
 * are not muted or archived. Launchers add up the notifications of badge-showing channels, so anything that must not
 * count goes on a channel without a badge.
 */
object BadgeRules {
    /** False for a muted or archived chat. An unknown chat (the list could not be loaded) counts. */
    fun counts(channel: Channel?, now: Long): Boolean =
        channel == null || (!channel.archived && !ChatListLogic.isMuted(channel, now))

    /** The number for a chat's notification once the server says [unread]: reading elsewhere only lowers it. */
    fun number(shown: Int, unread: Int): Int = minOf(shown, unread).coerceAtLeast(0)

    /** The name of the badge-less channel in the system's notification settings. */
    fun quietChannelName(language: String): String = when (language) {
        "fa" -> "گفتگوهای بی‌صدا و بایگانی‌شده"
        "ar" -> "المحادثات المكتومة والمؤرشفة"
        "ru" -> "Чаты без звука и в архиве"
        "tr" -> "Sessize alınan ve arşivlenen sohbetler"
        else -> "Muted and archived chats"
    }
}
