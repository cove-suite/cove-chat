package com.cove.chat.ui.screens

import com.cove.chat.data.remote.AppSignIn
import com.cove.chat.data.remote.SecurityProvider
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ConfirmAndAuditTest {
    private val server = "https://chat.example"

    @After
    fun reset() = AppSignIn.cancel()

    private fun begin(confirm: Boolean): String {
        val url = if (confirm) AppSignIn.beginSsoConfirm(server, "p1")!! else AppSignIn.beginSso(server, "p1")!!
        return "cove://sign-in?code=abc&state=${AppSignIn.save()!![1]}"
    }

    @Test
    fun aConfirmationAsksTheProviderAfresh() {
        assertTrue(AppSignIn.beginSsoConfirm(server, "p1")!!.startsWith("$server/api/sso/p1/start?to=app&confirm=1&challenge="))
    }

    @Test
    fun aConfirmationIsOnlyForSomeoneSignedInAndASignInForSomeoneSignedOut() {
        assertFalse(AppSignIn.receive(begin(confirm = true), signedIn = false))
        assertFalse(AppSignIn.receive(begin(confirm = false), signedIn = true))
    }

    @Test
    fun aConfirmationCodeIsNeverUsedAsASignIn() {
        assertTrue(AppSignIn.receive(begin(confirm = true), signedIn = true))
        assertNull(AppSignIn.take(server))
        assertNotNull(AppSignIn.take(server, confirm = true))
        assertNull(AppSignIn.take(server, confirm = true))
    }

    @Test
    fun aConfirmationSurvivesTheAppBeingRecreated() {
        val link = begin(confirm = true)
        val saved = AppSignIn.save()
        AppSignIn.cancel()
        AppSignIn.restore(saved)
        assertTrue(AppSignIn.receive(link, signedIn = true))
    }

    @Test
    fun onlyLinkedProvidersTheAppMayOpenAreOffered() {
        val list = listOf(SecurityProvider("p1", connected = true), SecurityProvider("p2"))
        assertEquals(listOf("p1"), confirmProviders(list, server).map { it.id })
        assertTrue(confirmProviders(list, "http://chat.example").isEmpty())
    }

    @Test
    fun resetIsOfferedAsOnTheWeb() {
        assertTrue(AdminSecurityLogic.canResetProtection("owner", "admin"))
        assertTrue(AdminSecurityLogic.canResetProtection("admin", null))
        assertFalse(AdminSecurityLogic.canResetProtection("admin", "owner"))
        assertFalse(AdminSecurityLogic.canResetProtection("moderator", null))
    }

    @Test
    fun theExportChecksumAndName() {
        val hash = AdminSecurityLogic.sha256Hex("abc".toByteArray())
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", hash)
        assertEquals("$hash  a.jsonl\n", AdminSecurityLogic.sha256sumLine(hash, "a.jsonl"))
        assertTrue(AdminSecurityLogic.checksumMatches(hash, ""))
        assertFalse(AdminSecurityLogic.checksumMatches(hash, "00"))
        assertEquals("x.jsonl", AdminSecurityLogic.exportName("attachment; filename=\"../x.jsonl\""))
        assertEquals("cove-audit.jsonl", AdminSecurityLogic.exportName(null))
    }
}
