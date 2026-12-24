package com.cove.chat.ui.screens

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class InviteLinksTest {
    private val hosts = InviteLinks.ownHosts("https://x.org", "https://chat.example.org:8443/app-sign-in")

    @Test
    fun findsTheCodeInAnyHostsJoinLink() {
        assertEquals("da316326-6fc71f5e628a82d", InviteLinks.code("http://localhost:5173/join/da316326-6fc71f5e628a82d"))
        assertEquals("abc123", InviteLinks.code("Join us: https://chat.example.com/join/abc123 see you!"))
    }

    @Test
    fun ignoresTextWithoutAJoinLink() {
        assertNull(InviteLinks.code("https://example.com/docs/join-us"))
        assertNull(InviteLinks.code("hello"))
    }

    @Test
    fun usesTheFirstLinkWhenThereAreSeveral() {
        assertEquals("one", InviteLinks.code("/join/one and /join/two"))
    }

    @Test
    fun shareTextNamesTheChannelAndCarriesTheUrl() {
        assertEquals("Join Design on Cove: https://x/join/c", InviteLinks.shareText("Design", "https://x/join/c"))
    }

    @Test
    fun pastedLinkIsTheWholeText() {
        assertEquals("abc-123", InviteLinks.codeOfPastedLink("https://chat.example.org/join/abc-123"))
        assertEquals("abc123", InviteLinks.codeOfPastedLink("  http://x.org/join/abc123/?ref=1 "))
        assertNull(InviteLinks.codeOfPastedLink("alice"))
        assertNull(InviteLinks.codeOfPastedLink("join the /join/ page"))
    }

    @Test
    fun joinFieldTakesALinkOrABareCode() {
        assertEquals("abc-12345678", InviteLinks.codeOfPastedInput("https://x.org/join/abc-12345678"))
        assertEquals("849df5ad-21117453193e260", InviteLinks.codeOfPastedInput(" 849df5ad-21117453193e260 "))
        assertNull(InviteLinks.codeOfPastedInput("alice"))
        assertNull(InviteLinks.codeOfPastedInput(""))
    }

    @Test
    fun aLinkThatOpensOrClosesTheMessageIsLeftOutOfTheText() {
        assertEquals("", InviteLinks.find("https://x.org/join/abc123", hosts)?.text)
        assertEquals("", InviteLinks.find("> chat.example.org:8443/join/abc123.", hosts)?.text)
        assertEquals("Come in", InviteLinks.find("Come in https://x.org/join/abc123?ref=1", hosts)?.text)
        assertEquals("see you there", InviteLinks.find("/join/abc123 see you there", hosts)?.text)
    }

    @Test
    fun aLinkInTheMiddleOfASentenceStays() {
        val text = "Join https://x.org/join/abc123 today"
        assertEquals(InviteLinks.InText("abc123", text), InviteLinks.find(text, hosts))
        assertNull(InviteLinks.find("no link here", hosts))
    }

    @Test
    fun onlyTheInvitesOwnLinkCountsAsItsPreview() {
        assertTrue(InviteLinks.isInviteUrl("https://x.org/join/abc123?a=1", "abc123"))
        assertFalse(InviteLinks.isInviteUrl("https://x.org/join/abc1234", "abc123"))
        assertFalse(InviteLinks.isInviteUrl(null, "abc123"))
    }

    @Test
    fun aLinkToAnotherServerIsNotAnInvite() {
        for (text in listOf(
            "https://other-cove.example/join/abc123", "Come in https://other.example/join/abc123", "other.example/join/abc123",
            "https://x.org.evil.example/join/abc123", "https://x.org@evil.example/join/abc123", "https://evil.example/?u=https://x.org/join/abc123"
        )) assertNull(text, InviteLinks.find(text, hosts))
    }

    @Test
    fun thisServersInviteIsFoundBehindAForeignLink() {
        assertEquals("mine", InviteLinks.find("https://other.example/join/theirs or https://x.org/join/mine", hosts)?.code)
    }

    @Test
    fun ownHostsAreTheServerAndItsWebAddress() {
        assertEquals(setOf("x.org", "chat.example.org"), hosts)
        // The web address is not known: any link may be an invite of this server.
        assertEquals(emptySet<String>(), InviteLinks.ownHosts("http://10.0.2.2:8080", ""))
        assertEquals("", InviteLinks.find("https://web.example/join/abc123", emptySet())?.text)
        assertEquals(setOf("x.org"), InviteLinks.ownHosts("https://X.org", "https://x.org/app-sign-in"))
        assertEquals("abc123", InviteLinks.codeOn("[Join](https://X.ORG:443/join/abc123)", hosts))
        assertEquals("abc123", InviteLinks.codeOn("**https://x.org/join/abc123**", hosts))
    }
}
