package com.cove.chat.ui.screens

import com.cove.chat.data.model.ServerVersion
import com.cove.chat.data.remote.ApiException
import com.cove.chat.data.remote.AppSignIn
import com.cove.chat.data.remote.LoginLayout
import com.cove.chat.data.remote.SignInMethods
import com.cove.chat.data.remote.SsoProvider
import com.cove.chat.data.remote.loginLayout
import com.cove.chat.data.remote.providerName
import com.cove.chat.data.remote.signInChallenge
import com.cove.chat.data.remote.webClientAddress
import com.cove.chat.ui.components.SsoAr
import com.cove.chat.ui.components.SsoFa
import com.cove.chat.ui.components.SsoRu
import com.cove.chat.ui.components.SsoTr
import com.cove.chat.ui.components.Translations
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private const val SERVER = "https://chat.example"
private const val ID = "0b6f7c1e-4a5d-4c7e-9a01-2f3b4c5d6e7f"

class SsoTest {
    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }
    private val school = SsoProvider(ID, "Harbor School")

    @After fun forget() = AppSignIn.cancel()

    private fun version(body: String) = json.decodeFromString<ServerVersion>(body)

    @Test fun aServerWithoutSignInHasPasswordsOnly() {
        assertNull(version("""{"version":"1"}""").signIn)
        assertEquals(LoginLayout(), loginLayout(null, SERVER))
        assertEquals(SignInMethods(), version("""{"version":"1","sign_in":{"sso":null}}""").signIn)
    }

    @Test fun providersPutTheFormBehindALink() {
        val signIn = version("""{"version":"1","sign_in":{"password":true,"sso":[{"id":"$ID","name":"Harbor School"}]}}""").signIn
        assertEquals(LoginLayout(listOf(school), formBehindLink = true), loginLayout(signIn, SERVER))
        assertEquals(LoginLayout(listOf(school), true, passwordsOff = true), loginLayout(SignInMethods(false, listOf(school)), SERVER))
        assertEquals(LoginLayout(), loginLayout(SignInMethods(true, emptyList()), SERVER))
    }

    @Test fun aProviderTheAppCannotOpenIsNotOffered() {
        val signIn = SignInMethods(true, listOf(school))
        assertEquals(LoginLayout(), loginLayout(signIn, "http://192.168.1.5:8080"))
        assertEquals(LoginLayout(), loginLayout(SignInMethods(true, listOf(SsoProvider("../x?y", "Bad"))), SERVER))
    }

    @Test fun theStartAddressFollowsTheContract() {
        val url = AppSignIn.beginSso("$SERVER/", ID)!!
        val (verifier, state) = AppSignIn.save()!!
        assertEquals("$SERVER/api/sso/$ID/start?to=app&challenge=${signInChallenge(verifier)}&state=$state&port=android", url)
        assertFalse(url.contains(verifier))
        assertNull(AppSignIn.beginSso("http://chat.example", ID))
        assertNull(AppSignIn.beginSso(SERVER, "a/b"))
    }

    @Test fun onlyTheNewestSignInIsWaitedFor() {
        val first = AppSignIn.beginSso(SERVER, ID)!!.substringAfter("state=").substringBefore('&')
        val second = AppSignIn.beginSso(SERVER, ID)!!.substringAfter("state=").substringBefore('&')
        assertFalse(AppSignIn.receive("cove://sign-in?code=c&state=$first", signedIn = false))
        assertTrue(AppSignIn.receive("cove://sign-in?code=c&state=$second", signedIn = false))
    }

    @Test fun aRestoredSignInIsFinishedThroughTheSameExchange() = runBlocking {
        val model = AppSignInViewModel()
        var opened = ""
        model.startSso(SERVER, ID) { opened = it; true }
        val saved = AppSignIn.save()!!
        AppSignIn.cancel()
        AppSignIn.restore(saved)
        AppSignIn.receive("cove://sign-in?code=c&state=${opened.substringAfter("state=").substringBefore('&')}", signedIn = false)
        var sent = ""
        model.exchange(SERVER) { sent = it.verifier; Result.failure(ApiException("auth.errors.sso_no_account", 401)) }
        assertEquals(saved[0], sent)
        assertEquals("There is no account for you here yet. Ask your admin for one.", model.error)
    }

    @Test fun onlyKnownKeysAreShown() = runBlocking {
        assertEquals("Password sign-in is turned off on this server.", signInError("auth.errors.password_off"))
        for (key in listOf("auth.errors.sso_state", "auth.errors.something_new: from the provider", "security.errors.new_one")) {
            assertEquals(key, "Something went wrong.", signInError(key))
        }
        val model = AppSignInViewModel()
        var opened = ""
        model.startSso(SERVER, ID) { opened = it; true }
        AppSignIn.receive("cove://sign-in?code=c&state=${opened.substringAfter("state=").substringBefore('&')}", signedIn = false)
        model.exchange(SERVER) { Result.failure(java.io.IOException("Unable to resolve host chat.example")) }
        assertEquals("Something went wrong.", model.error)
    }

    @Test fun aProviderNameIsOneLineOfPlainText() {
        val iso = { s: String -> "${Char(0x2068)}$s${Char(0x2069)}" }
        assertEquals(iso("Harbor School"), providerName("  Harbor\nSchool\u202E "))
        assertEquals(iso("a".repeat(80)), providerName("a".repeat(300)))
    }

    @Test fun theWebsiteIsTheWebClientOrTheServer() {
        assertEquals("https://app.example", webClientAddress("https://app.example/app-sign-in", SERVER))
        assertEquals(SERVER, webClientAddress("", SERVER))
        assertNull(webClientAddress("", "http://10.0.0.2"))
        assertNotNull(webClientAddress("", "http://localhost:8080"))
    }

    @Test fun everyNewStringIsTranslated() {
        for (map in listOf(SsoAr, SsoRu, SsoTr)) assertEquals(SsoFa.keys, map.keys)
        for (lang in listOf("fa", "ar", "ru", "tr")) {
            val table = Translations.table(lang)!!
            assertEquals(lang, emptyList<String>(), (SsoFa.keys + "Open browser" + "Sign in with a passkey").filter { it !in table })
        }
        for (map in listOf(SsoFa, SsoAr, SsoRu, SsoTr)) assertTrue(map.getValue("Continue with {name}").contains("{name}"))
    }
}
