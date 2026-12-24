package com.cove.chat.ui.screens

import com.cove.chat.data.model.EmailServer
import com.cove.chat.data.model.MyEmail
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.EmailEn
import com.cove.chat.ui.components.Translations
import java.time.ZoneOffset
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class EmailLogicTest {
    @After fun resetLanguage() {
        AppLanguage.code = "en"
    }

    @Test fun readsTheAnswersAsTheServerSendsThem() {
        val mine = Json.decodeFromString<MyEmail>(
            """{"address":"a@b.c","confirmed":true,"enabled":false,"wait_minutes":240,"only_direct":false,"problem":"refused"}"""
        )
        assertEquals(MyEmail("a@b.c", true, false, 240, false, "refused"), mine)
        val server = Json.decodeFromString<EmailServer>(
            """{"enabled":true,"host":"m","port":465,"security":"tls","username":"u","from":"f","server_url":"s","has_password":true}"""
        )
        assertTrue(server.hasPassword)
        assertNull(server.testedAt)
    }

    @Test fun picksTheStepFromTheAddress() {
        assertEquals(EmailStep.Add, EmailLogic.step(MyEmail(), false))
        assertEquals(EmailStep.Code, EmailLogic.step(MyEmail("a@b.c"), false))
        assertEquals(EmailStep.On, EmailLogic.step(MyEmail("a@b.c", confirmed = true), false))
        assertEquals(EmailStep.Add, EmailLogic.step(MyEmail("a@b.c", confirmed = true), true))
        assertTrue(EmailLogic.validAddress(" sara@example.com "))
        assertFalse(EmailLogic.validAddress("sara"))
    }

    @Test fun resendWaitsOneMinute() {
        assertEquals(0, EmailLogic.secondsLeft(null, 5_000))
        assertEquals(60, EmailLogic.secondsLeft(1_000, 1_000))
        assertEquals(1, EmailLogic.secondsLeft(1_000, 60_500))
        assertEquals(0, EmailLogic.secondsLeft(1_000, 90_000))
    }

    @Test fun saysWhatWentWrong() {
        assertEquals("That code is not right. Try again.", EmailLogic.error("email.errors.code"))
        assertEquals("That code ran out. Send a new one.", EmailLogic.error("email.errors.code_expired"))
        assertEquals("Couldn't reach the mail server.", EmailLogic.error("email.errors.connect"))
        assertEquals("Confirm it's you first.", EmailLogic.error("security.errors.confirm_required"))
        assertEquals("Something went wrong.", EmailLogic.error("email.errors.from_the_future"))
        assertTrue(EmailLogic.needsConfirm("security.errors.confirm_required"))
        assertFalse(EmailLogic.needsConfirm("email.errors.limit"))
        AppLanguage.code = "tr"
        assertEquals("Kod doğru değil. Tekrar deneyin.", EmailLogic.error("email.errors.code"))
    }

    @Test fun everyServerErrorHasItsOwnText() {
        val keys = listOf(
            "off", "address", "limit", "code", "code_expired", "wait", "none", "unconfirmed", "internal", "invalid_json",
            "password_long", "host", "port", "security", "username", "from", "server_url", "test_first", "connect", "tls",
            "auth", "refused"
        )
        keys.forEach { assertNotEquals("email.errors.$it", "Something went wrong.", EmailLogic.error("email.errors.$it")) }
    }

    @Test fun switchingOnNeedsATestOfTheSameSettings() {
        val server = EmailServer(host = "mail", port = 587, from = "a@b.c", serverUrl = "https://x", username = "u", hasPassword = true)
        val form = EmailForm.of(server)
        assertFalse(EmailLogic.canSave(form, server, null))
        assertTrue(EmailLogic.canSave(form.copy(host = "other"), server, null))
        val on = form.copy(enabled = true)
        assertFalse(EmailLogic.canSave(on, server, null))
        assertTrue(EmailLogic.canSave(on, server, form))
        assertTrue(EmailLogic.canSave(on, server.copy(testedAt = "2026-12-24T14:20:00Z"), null))
        assertFalse(EmailLogic.canSave(on.copy(port = "25"), server.copy(testedAt = "2026-12-24T14:20:00Z"), form))
        assertTrue(EmailLogic.passwordNeededAgain(form.copy(host = "other"), server))
        assertFalse(EmailLogic.passwordNeededAgain(form.copy(from = "d@e.f"), server))
    }

    @Test fun sendsTheMailPasswordOnlyWhenOneWasTyped() {
        val kept = EmailLogic.request(EmailForm(host = " mail ", port = ""), "me")
        assertFalse("smtp_password" in kept)
        assertFalse("to" in kept)
        assertEquals("mail", kept.getValue("host").jsonPrimitive.content)
        assertEquals("0", kept.getValue("port").jsonPrimitive.content)
        val typed = EmailLogic.request(EmailForm(password = "secret"), "me", " a@b.c ")
        assertEquals("secret", typed.getValue("smtp_password").jsonPrimitive.content)
        assertEquals("a@b.c", typed.getValue("to").jsonPrimitive.content)
    }

    @Test fun leavesTheOtherSettingsInTheConfigList() {
        assertTrue(EmailLogic.ownCard("email.host"))
        assertFalse(EmailLogic.ownCard("email.allow_private"))
        assertFalse(EmailLogic.ownCard("voice.server_room"))
        assertEquals("oops", EmailLogic.time("oops", ZoneOffset.UTC))
    }

    @Test fun everyEmailStringIsTranslated() {
        for (lang in listOf("fa", "ar", "ru", "tr")) {
            val table = Translations.table(lang)!!
            assertEquals(lang, emptyList<String>(), EmailEn.values.filter { it !in table })
            for (english in EmailEn.values) {
                val holes = Regex("\\{[a-z]+}").findAll(english).map { it.value }.toList()
                holes.forEach { assertTrue("$lang: $english", it in table.getValue(english)) }
            }
        }
    }
}
