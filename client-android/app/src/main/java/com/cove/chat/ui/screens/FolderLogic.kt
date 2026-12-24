package com.cove.chat.ui.screens

import com.cove.chat.data.model.Channel
import com.cove.chat.data.model.Folder
import kotlin.math.abs

/** Pure rules of the chat folder tabs, the Unread filter and "mark as unread" (FolderLogicTest). */
object FolderLogic {
    const val ALL = "all"
    const val DIRECT = "direct"
    const val GROUPS = "groups"

    /** Tab keys left to right: the three built-in ones, then the folders by id. */
    fun tabKeys(folders: List<Folder>): List<String> = listOf(ALL, DIRECT, GROUPS) + folders.map { it.id }

    /** Chats of a tab in list order. A folder also shows its archived chats; unknown ids are ignored. */
    fun tabChats(channels: List<Channel>, tab: String, folders: List<Folder>): List<Channel> = when (tab) {
        ALL -> ChatListLogic.mainList(channels)
        DIRECT -> ChatListLogic.mainList(channels).filter { it.isDirectMessage }
        GROUPS -> ChatListLogic.mainList(channels).filter { !it.isDirectMessage }
        else -> {
            val ids = folders.firstOrNull { it.id == tab }?.channelIds.orEmpty().toSet()
            // Archived chats sort among the others; only the folder shows them outside the archive.
            val members = channels.filter { it.id in ids }
            val order = ChatListLogic.mainList(members.map { if (it.archived) it.copy(archived = false, pinned = false) else it })
            val byId = members.associateBy { it.id }
            order.mapNotNull { byId[it.id] }
        }
    }

    /** The tab badge: chats with unread messages that are not muted. */
    fun badge(chats: List<Channel>, now: Long): Int = chats.count { it.unreadCount > 0 && !ChatListLogic.isMuted(it, now) }

    fun isUnread(ch: Channel): Boolean = ch.unreadCount > 0 || ch.markedUnread

    fun unreadTotal(chats: List<Channel>): Int = chats.count(::isUnread)

    /** The Unread filter; the chat that is open stays until the person leaves it. */
    fun filtered(chats: List<Channel>, unreadOnly: Boolean, openId: String?): List<Channel> =
        if (!unreadOnly) chats else chats.filter { isUnread(it) || it.id == openId }

    /** The dot of a chat marked as unread; a real unread count replaces it. */
    fun showsDot(ch: Channel): Boolean = ch.markedUnread && ch.unreadCount == 0

    /** The row menu says "Mark as read" when there is something to read or a mark. */
    fun offersMarkRead(ch: Channel): Boolean = isUnread(ch)

    /** The tab a horizontal swipe leads to, or [current] when the swipe is too short or there is no further tab. */
    fun swipeTarget(keys: List<String>, current: String, dx: Float, threshold: Float, rtl: Boolean): String {
        if (abs(dx) < threshold) return current
        val step = if ((dx < 0) != rtl) 1 else -1
        return keys.getOrNull(keys.indexOf(current) + step) ?: current
    }
}
