package com.cove.chat.ui.screens

import com.cove.chat.data.model.AuthUser
import com.cove.chat.data.model.ErrorBody
import com.cove.chat.data.remote.ApiException
import com.cove.chat.data.remote.AppSignIn
import com.cove.chat.data.remote.Protection
import com.cove.chat.data.remote.ProtectionGate
import com.cove.chat.data.remote.ProtectionState
import com.cove.chat.data.remote.RecoveryCodes
import com.cove.chat.data.remote.SecurityApi
import com.cove.chat.data.remote.SecurityInfo
import com.cove.chat.data.remote.ServerFeatures
import com.cove.chat.data.remote.TwoFactorSetup
import com.cove.chat.data.remote.canAppSignIn
import com.cove.chat.data.remote.parseSignInLink
import com.cove.chat.data.remote.protectionGate
import com.cove.chat.data.remote.secondStepMethods
import com.cove.chat.data.remote.signInChallenge
import com.cove.chat.data.remote.webOrigin
import com.cove.chat.ui.components.PasskeysAr
import com.cove.chat.ui.components.PasskeysFa
import com.cove.chat.ui.components.PasskeysRu
import com.cove.chat.ui.components.PasskeysTr
import com.cove.chat.ui.components.Translations
import java.time.Instant
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private const val SERVER = "https://chat.example"
private const val PAGE = "https://chat.example/app-sign-in"

class PasskeysTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val user = AuthUser(id = "u1", username = "sara")

    @After fun forget() {
        AppSignIn.cancel()
        ProtectionState.end()
    }

    private fun begin(): Map<String, String> {
        var seed = 0
        val url = AppSignIn.begin(SERVER, PAGE) { size -> seed++; ByteArray(size) { seed.toByte() } }!!
        return url.substringAfter('?').split('&').associate { it.substringBefore('=') to it.substringAfter('=') }
    }

    @Test fun theBrowserGetsTheHashNotTheVerifier() {
        assertEquals("zuQu-2oMvfv2V2B2RtyJEj2bTZ_h955uQDEUvTv2GI0", signInChallenge("abc-verifier"))
        val query = begin()
        assertEquals("android", query["to"])
        val verifier = AppSignIn.save()!![0]
        assertEquals(43, verifier.length)
        assertEquals(22, query["state"]!!.length)
        assertEquals(signInChallenge(verifier), query["challenge"])
        assertFalse(query.values.contains(verifier))
    }

    @Test fun everySignInGetsItsOwnSecrets() {
        AppSignIn.begin(SERVER, PAGE)
        val first = AppSignIn.save()!!
        AppSignIn.begin(SERVER, PAGE)
        assertNotEquals(first[0], AppSignIn.save()!![0])
        assertNotEquals(first[1], AppSignIn.save()!![1])
    }

    @Test fun onlyHttpsOrLocalhostIsOpened() {
        for (bad in listOf(
            "http://chat.example/app-sign-in", "http://localhost.evil.example/app-sign-in", "https://user@chat.example/x",
            "cove://sign-in", "intent://chat.example#Intent;end", "javascript:alert(1)", "file:///sdcard/x", "https:///app-sign-in",
            "https://chat.example/app-sign-in?x=1", "https://chat.example/app-sign-in#x", ""
        )) {
            assertNull(bad, AppSignIn.begin(SERVER, bad))
            assertNull(bad, webOrigin(bad))
        }
        assertNotNull(AppSignIn.begin(SERVER, "http://localhost:5173/app-sign-in"))
        assertEquals("https://chat.example:8443", webOrigin("https://chat.example:8443/app-sign-in"))
        assertTrue(canAppSignIn(listOf("passkeys"), PAGE))
        assertFalse(canAppSignIn(listOf("two_factor"), PAGE))
        assertFalse(canAppSignIn(listOf("passkeys"), ""))
    }

    @Test fun onlyTheExactLinkIsRead() {
        assertEquals("c-1" to "s_2", parseSignInLink("cove://sign-in?code=c-1&state=s_2"))
        assertEquals("c" to "s", parseSignInLink("cove://sign-in/?state=s&code=c&more=1"))
        for (bad in listOf(
            null, "", "cove:sign-in?code=c&state=s", "https://sign-in?code=c&state=s", "cove://sign-in.evil?code=c&state=s",
            "cove://a@sign-in?code=c&state=s", "cove://sign-in:80?code=c&state=s", "cove://sign-in/done?code=c&state=s",
            "cove://sign-in?code=c&state=s#f", "cove://sign-in?code=c", "cove://sign-in?state=s", "cove://sign-in?code=&state=s",
            "cove://sign-in?code=c&code=d&state=s", "cove://sign-in?code=c&state=s&state=t", "cove://sign-in?code=c%20d&state=s",
            "cove://sign-in?code=${"a".repeat(201)}&state=s", "cove://sign-in?code=c d&state=s", "not a link"
        )) assertNull(bad, parseSignInLink(bad))
    }

    @Test fun aLinkWithoutTheWaitingStateIsIgnored() {
        assertFalse(AppSignIn.receive("cove://sign-in?code=c&state=s", signedIn = false))
        val state = begin()["state"]!!
        assertFalse(AppSignIn.receive("cove://sign-in?code=c&state=wrong", signedIn = false))
        assertFalse(AppSignIn.receive("cove://sign-in?code=c", signedIn = false))
        assertNull(AppSignIn.code)
        // Still waiting for the real one.
        assertTrue(AppSignIn.receive("cove://sign-in?code=c&state=$state", signedIn = false))
        assertEquals("c", AppSignIn.code)
    }

    @Test fun theCodeIsUsedOnceAndOnlyWithTheSameServer() {
        val state = begin()["state"]!!
        val verifier = AppSignIn.save()!![0]
        AppSignIn.receive("cove://sign-in?code=c&state=$state", signedIn = false)
        val request = AppSignIn.take(SERVER)!!
        assertEquals("c" to verifier, request.code to request.verifier)
        assertNull(AppSignIn.take(SERVER))
        assertFalse(AppSignIn.receive("cove://sign-in?code=c&state=$state", signedIn = false))

        val again = begin()["state"]!!
        AppSignIn.receive("cove://sign-in?code=c&state=$again", signedIn = false)
        assertNull(AppSignIn.take("https://other.example"))
    }

    @Test fun savedStateBringsTheWaitingSignInBack() {
        val state = begin()["state"]!!
        val saved = AppSignIn.save()!!
        AppSignIn.cancel()
        assertNull(AppSignIn.save())
        AppSignIn.restore(saved)
        assertTrue(AppSignIn.receive("cove://sign-in?code=c&state=$state", signedIn = false))
    }

    @Test fun aSignedInAppIgnoresTheLink() {
        val state = begin()["state"]!!
        assertFalse(AppSignIn.receive("cove://sign-in?code=c&state=$state", signedIn = true))
        assertNull(AppSignIn.code)
        assertNull(AppSignIn.save())
    }

    @Test fun theExchangeSignsInOrSaysWhy() = runBlocking {
        val model = AppSignInViewModel()
        var opened = ""
        model.start(SERVER, PAGE) { opened = it; true }
        val state = opened.substringAfter("state=").substringBefore('&')
        AppSignIn.receive("cove://sign-in?code=c&state=$state", signedIn = false)
        model.exchange(SERVER) { Result.failure(ApiException("auth.errors.app_code_invalid", 401)) }
        assertEquals("That sign-in is no longer valid. Try again.", model.error)
        assertFalse(model.signedIn)
        assertFalse(model.busy)

        model.start(SERVER, PAGE) { opened = it; true }
        assertNull(model.error)
        AppSignIn.receive("cove://sign-in?code=c&state=${opened.substringAfter("state=").substringBefore('&')}", signedIn = false)
        model.exchange(SERVER) { Result.success(user) }
        assertTrue(model.signedIn)
    }

    @Test fun noBrowserSaysSo() {
        val model = AppSignInViewModel()
        model.start(SERVER, PAGE) { false }
        assertEquals("No web browser found.", model.error)
        assertNull(AppSignIn.save())
    }

    @Test fun theSecondStepKnowsItsMethods() {
        val body = json.decodeFromString<ErrorBody>("""{"error":"x","challenge":"c"}""")
        assertEquals(listOf("code"), secondStepMethods(body))
        val model = SecondStepViewModel()
        model.start("c", secondStepMethods(body))
        assertTrue(model.takesCode)
        assertFalse(model.takesPasskey)
        model.start("c", listOf("code", "passkey"))
        assertTrue(model.takesCode && model.takesPasskey)
        model.start("c", secondStepMethods(json.decodeFromString("""{"error":"x","methods":["passkey"]}""")))
        assertFalse(model.takesCode)
        assertTrue(model.takesPasskey)
    }

    @Test fun securityShapes() {
        val info = json.decodeFromString<SecurityInfo>(
            """{"two_factor":{"enabled":true,"recovery_left":8},"passkeys":[{"id":"p","name":"Phone","created_at":"2026-12-10T10:00:00Z"}],"protection":{"required":true,"due_at":"2026-12-31T10:00:00+01:00"}}"""
        )
        assertEquals(8, info.twoFactor.recoveryLeft)
        assertEquals("Phone", info.passkeys.single().name)
        assertNull(info.passkeys.single().lastUsedAt)
        assertEquals("2026-12-31T10:00:00+01:00", info.protection.dueAt)
        val old = json.decodeFromString<SecurityInfo>("""{"two_factor":{"enabled":false}}""")
        assertTrue(old.passkeys.isEmpty())
        assertFalse(old.protection.required)
        val features = ServerFeatures()
        features.update(listOf("passkeys"))
        assertTrue(features.passkeys.value)
        features.reset()
        assertFalse(features.passkeys.value)
    }

    @Test fun theGateFollowsTheDueDate() {
        val now = Instant.parse("2026-12-24T12:00:00Z")
        fun gate(due: String?, dismissed: Boolean = false, required: Boolean = true, blocked: Boolean = false) =
            protectionGate(Protection(required, due), blocked, dismissed, now)
        assertEquals(ProtectionGate.None, protectionGate(null, false, false, now))
        assertEquals(ProtectionGate.None, gate("2026-12-31T12:00:00Z", required = false))
        assertEquals(ProtectionGate.Ask, gate("2026-12-31T12:00:00Z"))
        assertEquals(ProtectionGate.None, gate("2026-12-31T12:00:00Z", dismissed = true))
        assertEquals(ProtectionGate.AskNow, gate("2026-12-25T11:00:00Z", dismissed = true))
        assertEquals(ProtectionGate.Block, gate("2026-12-24T12:00:00Z"))
        assertEquals(ProtectionGate.Block, gate("2026-12-31T12:00:00Z", dismissed = true, blocked = true))
        assertEquals(ProtectionGate.Ask, gate(null))
    }

    @Test fun aRefusalBlocksUntilTheServerSaysOtherwise() {
        ProtectionState.report()
        assertFalse(ProtectionState.blocked)
        ProtectionState.start()
        val session = ProtectionState.session
        ProtectionState.report()
        assertTrue(ProtectionState.blocked)
        ProtectionState.update(session - 1, Protection(false))
        assertTrue(ProtectionState.blocked)
        ProtectionState.update(session, Protection(false))
        assertFalse(ProtectionState.blocked)
        ProtectionState.report()
        ProtectionState.end()
        assertFalse(ProtectionState.blocked)
        assertNull(ProtectionState.info)
    }

    private class FakeSecurity(var fail: String? = null) : SecurityApi {
        val calls = mutableListOf<String>()
        private fun <T> answer(call: String, value: T): Result<T> {
            calls += call
            return fail?.let { Result.failure(ApiException(it, 400)) } ?: Result.success(value)
        }
        override suspend fun setupTwoFactor(password: String) = answer("setup:$password", TwoFactorSetup("ABCD", "otpauth://totp/Cove:a?secret=ABCD"))
        override suspend fun enableTwoFactor(code: String) = answer("enable:$code", RecoveryCodes(listOf("aaaa-bbbb")))
        override suspend fun disableTwoFactor(password: String) = answer("disable:$password", Unit)
        override suspend fun newRecoveryCodes(password: String) = answer("codes:$password", RecoveryCodes(listOf("cccc-dddd")))
        override suspend fun removePasskey(id: String, password: String) = answer("remove:$id:$password", Unit)
    }

    @Test fun turningOnShowsTheKeyThenTheCodes() = runBlocking {
        val api = FakeSecurity()
        val model = SecurityViewModel()
        model.ask(SecurityAction.TurnOn)
        model.submitPassword(api)
        assertTrue(api.calls.isEmpty())
        model.password = "pw"
        model.submitPassword(api)
        assertEquals("ABCD", model.secret)
        assertEquals("", model.password)
        assertFalse(model.type("12345"))
        assertTrue(model.type("۱۲۳۴۵۶"))
        model.submitCode(api)
        assertEquals(listOf("setup:pw", "enable:123456"), api.calls)
        assertEquals(listOf("aaaa-bbbb"), model.codes)
        assertNull(model.secret)
        assertNull(model.action)
        assertEquals(1, model.changed)
        model.done()
        assertFalse(model.active)
    }

    @Test fun aWrongCodeAndAnExpiredSetup() = runBlocking {
        val api = FakeSecurity()
        val model = SecurityViewModel()
        model.ask(SecurityAction.TurnOn)
        model.password = "pw"
        model.submitPassword(api)
        model.type("123456")
        api.fail = "auth.errors.invalid_code"
        model.submitCode(api)
        assertEquals("That code is not right. Try again.", model.error)
        assertEquals("", model.code)
        assertEquals("ABCD", model.secret)
        model.type("654321")
        api.fail = "security.errors.setup_expired"
        model.submitCode(api)
        assertNull(model.secret)
        assertEquals(SecurityAction.TurnOn, model.action)
        assertEquals("Setup took too long. Start again.", model.error)
    }

    @Test fun thePasswordActions() = runBlocking {
        val api = FakeSecurity()
        val model = SecurityViewModel()
        for (action in listOf(SecurityAction.TurnOff, SecurityAction.NewCodes, SecurityAction.RemovePasskey("p1", "Phone"))) {
            model.ask(action)
            model.password = "pw"
            model.submitPassword(api)
            assertNull(model.action)
            model.done()
        }
        assertEquals(listOf("disable:pw", "codes:pw", "remove:p1:pw"), api.calls)
        assertEquals(3, model.changed)

        api.fail = "admin.errors.password_invalid"
        model.ask(SecurityAction.TurnOff)
        model.password = "no"
        model.submitPassword(api)
        assertEquals(SecurityAction.TurnOff, model.action)
        assertNotNull(model.error)
        model.close()
        assertEquals("", model.password)
        assertNull(model.error)
    }

    @Test fun errorTexts() {
        for (key in listOf(
            "auth.errors.invalid_code", "auth.errors.app_code_invalid", "auth.errors.passkey_failed", "security.errors.passkeys_off",
            "security.errors.already_on", "security.errors.not_on", "security.errors.setup_expired", "security.errors.not_allowed",
            "security.errors.protection_required", "admin.errors.password_invalid", "admin.errors.too_many_attempts"
        )) {
            val text = signInError(key)
            assertFalse("$key -> $text", text.isBlank() || text.contains(".errors."))
        }
        assertEquals("Something went wrong.", signInError(null))
    }

    @Test fun datesOfTheServerAreReadOrLeftOut() {
        assertEquals("", signInDate(null))
        assertEquals("", signInDate("soon"))
        assertTrue(signInDate("2026-12-31T10:00:00Z", java.time.ZoneOffset.UTC).contains("2026"))
    }

    @Test fun everyNewStringIsTranslated() {
        val keys = PasskeysFa.keys
        for (map in listOf(PasskeysAr, PasskeysRu, PasskeysTr)) assertEquals(keys, map.keys)
        for (lang in listOf("fa", "ar", "ru", "tr")) {
            val table = Translations.table(lang)!!
            val shared = listOf("On", "Off", "Turn off", "Enter your password to continue.", "Cancel", "Continue", "Password", "Copy", "Copied", "Done", "Share", "Sign out")
            assertEquals(lang, emptyList<String>(), (keys + shared).filter { it !in table })
        }
        val placeholder = Regex("\\{[a-z]+\\}")
        for (map in listOf(PasskeysFa, PasskeysAr, PasskeysRu, PasskeysTr)) {
            for ((english, translated) in map) {
                assertEquals(english, placeholder.findAll(english).map { it.value }.toSet(), placeholder.findAll(translated).map { it.value }.toSet())
            }
        }
    }
}
