package com.cove.chat.ui.screens

import com.cove.chat.data.model.AuthUser
import com.cove.chat.data.model.ErrorBody
import com.cove.chat.data.remote.ApiException
import com.cove.chat.data.remote.SecondStepRequest
import com.cove.chat.data.remote.SecurityInfo
import com.cove.chat.data.remote.ServerFeatures
import com.cove.chat.data.remote.secondStepChallenge
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.Translations
import com.cove.chat.ui.components.TwoStepAr
import com.cove.chat.ui.components.TwoStepFa
import com.cove.chat.ui.components.TwoStepRu
import com.cove.chat.ui.components.TwoStepTr
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SecondStepTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val user = AuthUser(id = "u1", username = "sara")

    private fun body(text: String) = json.decodeFromString<ErrorBody>(text)

    private fun refused(key: String, status: Int = 401): Result<AuthUser> = Result.failure(ApiException(key, status))

    private fun started(digits: String = "") = SecondStepViewModel().apply {
        start("ch")
        if (digits.isNotEmpty()) type(digits)
    }

    @Test fun theSecondStepAnswerCarriesItsChallenge() {
        val answer = body("""{"error":"auth.errors.second_step_required","code":"forbidden","challenge":"abc"}""")
        assertEquals("abc", secondStepChallenge(403, answer))
        assertNull(secondStepChallenge(401, answer))
        assertNull(secondStepChallenge(403, body("""{"error":"auth.errors.second_step_required"}""")))
        assertNull(secondStepChallenge(403, body("""{"error":"admin.errors.forbidden","challenge":"abc"}""")))
        assertNull(secondStepChallenge(403, null))
    }

    @Test fun requestAndSecurityShapes() {
        assertEquals("""{"challenge":"c","code":"123456"}""", json.encodeToString(SecondStepRequest("c", "123456")))
        assertTrue(json.decodeFromString<SecurityInfo>("""{"two_factor":{"enabled":true,"recovery_left":8},"password_changed_at":"x"}""").twoFactor.enabled)
        assertFalse(json.decodeFromString<SecurityInfo>("""{"two_factor":{"enabled":false,"recovery_left":0}}""").twoFactor.enabled)
    }

    @Test fun theCapabilityTurnsTheRowOn() {
        val features = ServerFeatures()
        features.update(listOf("two_factor"))
        assertTrue(features.twoFactor.value)
        features.reset()
        assertFalse(features.twoFactor.value)
    }

    @Test fun onlyTheSixthDigitAsksToSend() {
        val s = started()
        assertFalse(s.type("12345"))
        assertTrue(s.type("123456"))
        assertFalse(s.type("1234567"))
        assertEquals("123456", s.code)
    }

    @Test fun persianAndArabicDigitsAreRead() {
        assertEquals("123456", codeDigits("۱۲۳٤٥٦"))
        assertEquals("12", codeDigits(" 1-a2 "))
    }

    @Test fun aShortCodeIsNotSent() = runBlocking {
        val s = started("123")
        var calls = 0
        s.submit { _, _ -> calls++; Result.success(user) }
        assertEquals(0, calls)
    }

    @Test fun theRightCodeSignsIn() = runBlocking {
        val s = started("123456")
        var sent = ""
        s.submit { challenge, code -> sent = "$challenge:$code"; Result.success(user) }
        assertEquals("ch:123456", sent)
        assertTrue(s.signedIn)
    }

    @Test fun aWrongCodeClearsTheBoxes() = runBlocking {
        val s = started("123456")
        s.submit { _, _ -> refused("auth.errors.invalid_code") }
        assertEquals("That code is not right. Try again.", s.error)
        assertEquals("", s.code)
        assertEquals("ch", s.challenge)
        assertFalse(s.busy)
    }

    @Test fun tooManyAttemptsSaysSo() = runBlocking {
        val s = started("123456")
        s.submit { _, _ -> refused("auth.errors.too_many_attempts", 429) }
        assertEquals("Too many wrong codes. Try again in a few minutes.", s.error)
    }

    @Test fun anExpiredChallengeGoesBackToThePassword() = runBlocking {
        val s = started("123456")
        s.submit { _, _ -> refused("auth.errors.challenge_expired") }
        assertNull(s.challenge)
        assertTrue(s.expired)
        assertEquals("", s.code)
    }

    @Test fun aRecoveryCodeIsSentAsTyped() = runBlocking {
        val s = started("12")
        s.switchMode()
        assertEquals("", s.code)
        assertFalse(s.type(" k4mt-9wzp "))
        var sent = ""
        s.submit { _, code -> sent = code; refused("auth.errors.invalid_code") }
        assertEquals("k4mt-9wzp", sent)
        // Kept, so a typo can be fixed.
        assertEquals(" k4mt-9wzp ", s.code)
    }

    @Test fun aLateFailureAfterBackIsIgnored() = runBlocking {
        val s = started("123456")
        s.submit { _, _ -> s.cancel(); refused("auth.errors.invalid_code") }
        assertNull(s.challenge)
        assertNull(s.error)
        assertFalse(s.busy)
    }

    @Test fun everyNewStringIsTranslated() {
        val keys = TwoStepFa.keys
        for (map in listOf(TwoStepAr, TwoStepRu, TwoStepTr)) assertEquals(keys, map.keys)
        for (lang in listOf("fa", "ar", "ru", "tr")) {
            val table = Translations.table(lang)!!
            assertTrue((keys + listOf("On", "Off", "Log In")).all { it in table })
        }
        assertEquals("en", AppLanguage.code)
    }
}
