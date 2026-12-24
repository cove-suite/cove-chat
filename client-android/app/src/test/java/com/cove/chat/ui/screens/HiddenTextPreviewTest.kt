package com.cove.chat.ui.screens

import com.cove.chat.bots.BotLogic
import com.cove.chat.crypto.CryptoManager
import com.cove.chat.data.local.BodyCache
import com.cove.chat.data.model.Channel
import com.cove.chat.data.model.Message
import com.cove.chat.data.model.PinLogic
import com.cove.chat.data.model.extractLinks
import com.cove.chat.data.model.indexMessage
import com.cove.chat.data.model.linkTitle
import com.cove.chat.data.model.previewText
import com.cove.chat.data.model.sourceText
import com.cove.chat.ui.components.plainPreview
import com.cove.chat.ui.components.visibleSource
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Every place that shows a message outside its bubble says "Hidden text", never the content. */
class HiddenTextPreviewTest {
    private val body = "Yes! ||The gardener did it||"
    private val shown = "Yes! Hidden text"

    @Before
    fun setUp() {
        CryptoManager.bodyCache = BodyCache().apply { put(BodyCache.key("c", "n"), body) }
    }

    @After
    fun tearDown() { CryptoManager.bodyCache = null }

    private fun message() = Message(id = "m", channelId = "c", senderId = "u", ciphertext = "x", nonce = "n")

    @Test
    fun replyQuotesPinsRemindersAndNotifications() {
        // previewText is what notifications and reply quotes print; pins shorten it, reminders translate around it.
        assertEquals(shown, message().previewText())
        assertEquals(shown, PinLogic.snippet(message().previewText()))
        assertEquals(shown, quotedText(message()))
        // Copy and edit keep the source.
        assertEquals(body, message().sourceText())
    }

    @Test
    fun chatList() {
        val ch = Channel(id = "c", lastMessageCiphertext = "x", lastMessageNonce = "n", lastMessageType = "text", lastMessageSenderId = "me")
        assertEquals("You: $shown", previewFor(ch, "me"))
    }

    @Test
    fun searchResultsAndSharedLinks() {
        val line = snippetAround(plainPreview(body), "gardener")
        assertEquals(shown, line.before + line.match + line.after)
        val long = "a".repeat(1990) + " ||the secret ending of the book||"
        assertFalse("secret" in indexMessage("m", "u", "", "text", long)!!.text)
        assertEquals(body, indexMessage("m", "u", "", "text", body)!!.text)
        assertTrue(indexMessage("m", "u", "", "text", "||https://a.example/x||")!!.links.isEmpty())
        assertEquals("a.example", linkTitle(plainPreview("||x|| https://a.example").replace("Hidden text", ""), "https://a.example", "a.example"))
    }

    @Test
    fun hiddenLinksGetNoPreviewOrInviteCard() {
        assertTrue(extractLinks("see ||https://a.example|| and ||[b](https://b.example)||").isEmpty())
        assertEquals(listOf("https://c.example"), extractLinks("||x|| https://c.example").map { it.url })
        assertNull(InviteLinks.codeOn(visibleSource("||https://chat.example/join/abc||"), emptySet()))
        assertEquals("abc", InviteLinks.codeOn(visibleSource("||x|| https://chat.example/join/abc"), emptySet()))
    }

    @Test
    fun botPreviewsButNotTheExport() {
        val bot = """{"text":"**a** ||b||"}"""
        assertEquals("a Hidden text", BotLogic.preview(bot))
        assertEquals("**a** ||b||", BotLogic.preview(bot, keepHidden = true))
    }
}
