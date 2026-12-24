package com.cove.chat.notify

import com.cove.chat.CoveApp
import com.cove.chat.data.model.Message
import com.cove.chat.data.model.ReminderLogic
import com.cove.chat.data.model.ReminderLookup
import com.cove.chat.data.model.previewText
import com.cove.chat.data.model.fileMeta
import com.cove.chat.data.model.groupKey
import com.cove.chat.ui.screens.loadQuoted
import com.cove.chat.ui.screens.quotedText
import com.cove.chat.ui.screens.MentionKind
import com.cove.chat.ui.screens.MentionLogic

/**
 * Raises the local notification for a new message that arrived over the WebSocket, or that a push wake-up made the app
 * fetch. Everything the notification shows is decrypted on this device. Does nothing for your own messages, for the
 * chat you are looking at, or when the chat's mute rules say to stay quiet.
 */
suspend fun CoveApp.notifyIncoming(m: Message) {
    val me = preferencesManager.userId
    val watching = ActiveChat.foreground && ActiveChat.channelId == m.channelId
    if (!ReminderLogic.notifies(m.type, m.senderId, me)) return
    // Someone I agreed to help sent an SOS: it rings through mute, as its own alert, and it alerts even while I am
    // looking at that very chat (the card appearing in the open chat is not enough for an emergency).
    if (m.type == "sos") {
        val body = com.cove.chat.sos.SosLogic.parseBody(com.cove.chat.crypto.CryptoManager.decryptMessage(m.channelId, m.ciphertext, m.nonce))
        if (com.cove.chat.sos.SosLogic.ringsThroughMute(body, m.senderId, me.orEmpty(), com.cove.chat.sos.SosManager.acceptedAskers())) {
            com.cove.chat.sos.SosNotifier.raise(this, m)
            return
        }
    }
    if (watching) return
    // The channel list gives the display name (DM partner or channel name).
    val channels = apiClient.getChannels().getOrNull()
    // The server's counts also say what was read on another device since the notifications were posted.
    channels?.let(notificationHelper::sync)
    val channel = channels?.firstOrNull { it.id == m.channelId }
    // Muted chats stay silent (no notification, no sound), except a direct @mention of me; @everyone / @here
    // follow the mute unless the "Notify for @everyone in muted chats" setting is on.
    val kind = MentionLogic.kindFor(m, me.orEmpty())
    val allowed = MentionLogic.mentionNotifyDecision(
        channel, kind, preferencesManager.notifyEveryoneInMuted, System.currentTimeMillis()
    )
    if (!allowed) return
    val title = channel?.displayName(me) ?: "Cove"
    val sender = channel?.memberNames?.get(m.senderId) ?: title
    val photo = channel?.memberAvatars?.get(m.senderId)?.let { id -> kotlinx.coroutines.withTimeoutOrNull(3000) { com.cove.chat.data.remote.AvatarCache.load(id) } }
    val headline = if (kind != MentionKind.NONE) {
        val chat = if (channel?.isDirectMessage == false) "#$title" else title
        com.cove.chat.ui.components.t("{sender} mentioned you in {chat}").replace("{sender}", sender).replace("{chat}", chat)
    } else null
    // A reminder shows the message it is about when that is found quickly, else just that it is a reminder.
    if (m.type == "reminder") {
        val word = com.cove.chat.ui.components.t("Reminder")
        val target = ReminderLogic.parseBody(com.cove.chat.crypto.CryptoManager.decryptMessage(m.channelId, m.ciphertext, m.nonce))
        val found = target?.let { kotlinx.coroutines.withTimeoutOrNull(4000) { loadQuoted(it) } }
        val quoted = (found?.lookup as? ReminderLookup.Found)?.let { "${found.author}: ${quotedText(it.message)}" }
        notificationHelper.showReminder(m.channelId, title, quoted?.let { "$word: $it" } ?: word, m.id)
        return
    }
    notificationHelper.showMessage(m.channelId, title, channel?.isDirectMessage == false, sender, m.previewText().let { if (m.type == "text" || !m.fileMeta()?.caption.isNullOrBlank()) it else com.cove.chat.ui.components.t(it) }, avatar = photo, mentionHeadline = headline, counted = BadgeRules.counts(channel, System.currentTimeMillis()), group = m.groupKey?.let { m.channelId + "/" + it })
}
