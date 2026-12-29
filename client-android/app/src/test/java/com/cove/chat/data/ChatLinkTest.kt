package com.cove.chat.data

import com.cove.chat.data.model.Channel
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ChatLinkTest {
    private val server = "https%3A%2F%2Fchat.example.com"
    private fun open(path: String, s: String = server) = "cove://open?server=$s&path=$path"

    @Test
    fun openLinks() {
        val chat = ChatLink("https://chat.example.com", "ab_1-C")
        listOf(
            open("%2Fc%2Fab_1-C") to chat,
            open("/c/ab_1-C") to chat,
            "cove://open/?path=/c/ab_1-C&server=HTTPS://Chat.Example.com:443" to chat,
            open("/c/ab_1-C/m/m1") to chat.copy(messageId = "m1"),
            open("%2Fc%2Fab_1-C%2Fcall") to chat.copy(call = true),
            open("/c/a", "http%3A%2F%2F192.168.1.5%3A8080") to ChatLink("http://192.168.1.5:8080", "a"),
            open("/c/" + "a".repeat(128)) to ChatLink("https://chat.example.com", "a".repeat(128)),
        ).forEach { (link, expected) -> assertEquals(link, expected, parseOpenLink(link)) }
    }

    @Test
    fun hostileLinks() {
        listOf(
            null, "", "cove://open", "cove://open?", "cove://sign-in?code=a&state=b", "cove://stickers/a",
            "https://open?server=$server&path=/c/a",
            "cove://user@open?server=$server&path=/c/a",
            "cove://open:1?server=$server&path=/c/a",
            "cove://open/x?server=$server&path=/c/a",
            open("/c/a") + "#x",
            open("/c/a") + "&path=/c/b",
            open("/c/a") + "&server=$server",
            open("/c/a") + "&x=1",
            open("/c/a") + "&",
            "cove://open?server=$server",
            open("/c/"), open("/c/a/"), open("/c/a/m/"), open("/c/a/call/x"), open("/c/a/m/b/call"), open("/x/a"), open("c/a"),
            open("/c/.."), open("/c/a%2F..%2Fb"), open("/c/%2e%2e"), open("%252Fc%252Fa"), open("/c/a%00"), open("/c/a%0A"),
            open("/c/a%20"), open("/c/a+b"), open("/c/%C3%A9"), open("/c/a%2"), open("/c/a%zz"), open("/c/a%3Fx%3D1"),
            open("/c/" + "a".repeat(129)),
            open("/c/a", "chat.example.com"),
            open("/c/a", "ftp%3A%2F%2Fchat.example.com"),
            open("/c/a", "https%3A%2F%2Fuser%40chat.example.com"),
            open("/c/a", "https%3A%2F%2Fchat.example.com%2F"),
            open("/c/a", "https%3A%2F%2Fchat.example.com%2Fpath"),
            open("/c/a", "https%3A%2F%2Fchat.example.com%3Fa"),
            open("/c/a", "https%3A%2F%2Fchat.example.com%23a"),
            open("/c/a", "https%3A%2F%2Fchat.example.com%5C%40evil.com"),
            open("/c/a", "https%3A%2F%2Fchat.example.com%3A99999"),
            open("/c/a", "https%3A%2F%2F"),
            open("/c/a", "a".repeat(1100)),
        ).forEach { assertNull(it, parseOpenLink(it)) }
    }

    @Test
    fun sameServerComparesSchemeHostAndPort() {
        val own = listOf("https://chat.example.com/")
        assertTrue(sameServer("https://CHAT.example.com", own))
        assertTrue(sameServer("https://chat.example.com:443", own))
        assertFalse(sameServer("http://chat.example.com", own))
        assertFalse(sameServer("https://chat.example.com:8443", own))
        assertFalse(sameServer("https://chat.example.com.evil.com", own))
        assertFalse(sameServer("https://example.com", own))
        assertTrue(sameServer("http://lan.local", listOf("http://lan.local:80")))
        assertFalse(sameServer("https://chat.example.com", listOf("")))
    }

    @Test
    fun webLinksOnlyOfThisServer() {
        val own = listOf("https://chat.example.com")
        assertEquals(ChatLink("https://chat.example.com", "a", "b"), parseWebChatLink("https://chat.example.com/c/a/m/b", own))
        assertEquals(true, parseWebChatLink("https://Chat.example.com:443/c/a/call", own)?.call)
        listOf(
            "https://other.example.com/c/a", "http://chat.example.com/c/a", "https://chat.example.com/c/a?x=1",
            "https://chat.example.com/join/abc", "https://chat.example.com", "https://evil.com\\@chat.example.com/c/a",
            "https://chat.example.com@evil.com/c/a", "mailto:a@chat.example.com",
        ).forEach { assertNull(it, parseWebChatLink(it, own)) }
    }

    @Test
    fun aLinkWaitsForSignInAndUnlockAndIsTakenOnce() {
        ChatLinks.receive("cove://open?server=nonsense")
        assertNull(ChatLinks.pending)
        ChatLinks.receive(open("/c/a"))
        assertNull(ChatLinks.take(signedIn = false, locked = false))
        assertNull(ChatLinks.take(signedIn = true, locked = true))
        assertEquals("a", ChatLinks.take(signedIn = true, locked = false)?.channelId)
        assertNull(ChatLinks.take(signedIn = true, locked = false))
    }

    private class FakeApp(
        var list: Result<List<Channel>> = Result.success(listOf(Channel(id = "a", name = "design"))),
        val gone: Boolean = false,
        val inCall: Boolean = false,
    ) : ChatLinkApp {
        val done = mutableListOf<String>()
        override suspend fun ownAddresses(link: ChatLink) = listOf("https://chat.example.com")
        override suspend fun chats() = list
        override suspend fun messageGone(channelId: String, messageId: String) = gone
        override fun openChat(chat: Channel, messageId: String?) { done += "open ${chat.id} ${messageId.orEmpty()}".trim() }
        override fun messageNotHere() { done += "gone" }
        override fun inCallOf(channelId: String) = inCall
        override fun openCall(chat: Channel) { done += "call ${chat.id}" }
    }

    private val link = ChatLink("https://chat.example.com", "a")
    private fun follow(link: ChatLink, app: FakeApp) = runBlocking { followChatLink(link, app) }

    @Test
    fun anotherServerNoAccessAndNetworkErrorOpenNothing() {
        val app = FakeApp()
        assertEquals(ChatLinkResult.OtherServer("x.example.com"), follow(link.copy(server = "https://x.example.com"), app))
        assertEquals(ChatLinkResult.NoAccess, follow(link.copy(channelId = "zz"), app))
        app.list = Result.failure(java.io.IOException())
        assertEquals(ChatLinkResult.Failed, follow(link, app))
        assertEquals(emptyList<String>(), app.done)
    }

    @Test
    fun aMessageLinkJumpsOrSaysItIsGone() {
        val there = FakeApp()
        assertEquals(ChatLinkResult.Done, follow(link.copy(messageId = "m"), there))
        assertEquals(listOf("open a m"), there.done)
        val gone = FakeApp(gone = true)
        follow(link.copy(messageId = "m"), gone)
        assertEquals(listOf("open a", "gone"), gone.done)
    }

    @Test
    fun aCallLinkNeverJoinsBeforeThePress() {
        val app = FakeApp()
        val result = follow(link.copy(call = true), app)
        assertTrue(result is ChatLinkResult.AskCall)
        assertEquals(listOf("open a"), app.done)
    }

    @Test
    fun alreadyInTheCallJustOpensIt() {
        val app = FakeApp(inCall = true)
        assertEquals(ChatLinkResult.Done, follow(link.copy(call = true), app))
        assertEquals(listOf("call a"), app.done)
    }

    @Test
    fun chatsWithoutCallsOnlyOpen() {
        val app = FakeApp(list = Result.success(listOf(Channel(id = "a", kind = "saved"))))
        assertEquals(ChatLinkResult.Done, follow(link.copy(call = true), app))
        assertEquals(listOf("open a"), app.done)
        assertFalse(chatHasCalls(Channel(id = "a", memberSystem = mapOf("s" to true))))
        assertFalse(chatHasCalls(Channel(id = "a", federatedDomain = "b.example.com")))
    }

    @Test
    fun theCallQuestion() {
        assertEquals(CallQuestion(start = true, others = emptyList()), callQuestion(emptyList(), "me"))
        assertEquals(CallQuestion(start = false, others = listOf("j", "p")), callQuestion(listOf("j", "me", "p", "j"), "me"))
        assertEquals(CallQuestion(start = false, others = emptyList()), callQuestion(listOf("me"), "me"))
    }
}
