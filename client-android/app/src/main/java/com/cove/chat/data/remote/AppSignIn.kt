package com.cove.chat.data.remote

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.net.URI
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import kotlinx.serialization.Serializable

/** `POST /api/login/app`; not a data class, so the code and verifier never end up in a printed string. */
@Serializable
class AppCodeRequest(val code: String, val verifier: String)

private val TOKEN = Regex("[A-Za-z0-9_-]{1,200}")

private fun base64Url(bytes: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)

private fun randomBytes(size: Int): ByteArray = ByteArray(size).also { SecureRandom().nextBytes(it) }

/** What goes to the browser in place of the verifier. */
fun signInChallenge(verifier: String): String =
    base64Url(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)))

/** [url] when the app may open it: https, or http on localhost. */
private fun webAddress(url: String): URI? {
    val uri = runCatching { URI(url) }.getOrNull() ?: return null
    val host = uri.host ?: return null
    val safe = uri.scheme == "https" || (uri.scheme == "http" && host == "localhost")
    return uri.takeIf { safe && uri.rawUserInfo == null && uri.rawQuery == null && uri.rawFragment == null }
}

/** The web client's address (where passkeys are added), from `app_sign_in_url`. */
fun webOrigin(signInUrl: String): String? = webAddress(signInUrl)?.let { "${it.scheme}://${it.rawAuthority}" }

/** The provider's start address on [server]; null when the app may not open it. */
fun ssoStartUrl(server: String, providerId: String): String? {
    if (!TOKEN.matches(providerId) || webAddress(server) == null) return null
    return "${server.trimEnd('/')}/api/sso/$providerId/start"
}

fun canAppSignIn(capabilities: List<String>?, signInUrl: String): Boolean =
    ApiStandard.hasCapability(capabilities, "passkeys") && webAddress(signInUrl) != null

/** The code and state of a `cove://sign-in` link, or null when it is anything else. */
fun parseSignInLink(link: String?): Pair<String, String>? {
    val uri = runCatching { URI(link.orEmpty()) }.getOrNull() ?: return null
    if (uri.scheme != "cove" || uri.rawAuthority != "sign-in" || uri.rawFragment != null) return null
    if (uri.rawPath != "" && uri.rawPath != "/") return null
    val params = uri.rawQuery.orEmpty().split('&').map { it.substringBefore('=') to it.substringAfter('=', "") }
    fun only(name: String) = params.filter { it.first == name }.singleOrNull()?.second?.takeIf { TOKEN.matches(it) }
    return (only("code") ?: return null) to (only("state") ?: return null)
}

/**
 * The sign-in that is waiting for the browser. Lives in memory and in the activity's saved state only, so it
 * survives the process being killed while the browser is in front and is never written to disk by the app.
 */
object AppSignIn {
    private class Pending(val verifier: String, val state: String, val server: String, val confirm: Boolean = false)

    private var pending: Pending? = null

    /** The one-time code a link brought back, until [take] uses it. */
    var code by mutableStateOf<String?>(null)
        private set

    /** True while the waiting sign-in only proves who the signed-in person is. */
    val confirming: Boolean get() = pending?.confirm == true || confirmCode

    private var confirmCode = false

    /**
     * A signed-in person proves who they are at a provider: the same browser sign-in, which the server asks the
     * provider to do afresh. It ends in a new session that the server counts as confirmed.
     */
    fun beginSsoConfirm(server: String, providerId: String, random: (Int) -> ByteArray = ::randomBytes): String? {
        val start = ssoStartUrl(server, providerId) ?: return null
        val next = waitFor(server, random, confirm = true)
        return "$start?to=app&confirm=1&challenge=${signInChallenge(next.verifier)}&state=${next.state}&port=android"
    }

    /** Starts a sign-in to [server] and returns the address to open, or null when [signInUrl] is not allowed. */
    fun begin(server: String, signInUrl: String, random: (Int) -> ByteArray = ::randomBytes): String? {
        if (webAddress(signInUrl) == null) return null
        val next = waitFor(server, random)
        return "$signInUrl?challenge=${signInChallenge(next.verifier)}&state=${next.state}&to=android"
    }

    /** The same sign-in, through one of the server's single sign-on providers. */
    fun beginSso(server: String, providerId: String, random: (Int) -> ByteArray = ::randomBytes): String? {
        val start = ssoStartUrl(server, providerId) ?: return null
        val next = waitFor(server, random)
        return "$start?to=app&challenge=${signInChallenge(next.verifier)}&state=${next.state}&port=android"
    }

    /** New secrets for one sign-in; an earlier one stops waiting. */
    private fun waitFor(server: String, random: (Int) -> ByteArray, confirm: Boolean = false): Pending {
        cancel()
        return Pending(base64Url(random(32)), base64Url(random(16)), server, confirm).also { pending = it }
    }

    /** Takes a link the system handed to the app. One without the waiting state changes nothing. */
    fun receive(link: String?, signedIn: Boolean): Boolean {
        val waiting = pending ?: return false
        val (received, state) = parseSignInLink(link) ?: return false
        if (!MessageDigest.isEqual(state.toByteArray(), waiting.state.toByteArray())) return false
        // A sign-in is only for someone signed out, a confirmation only for someone signed in.
        if (signedIn != waiting.confirm) {
            cancel()
            return false
        }
        confirmCode = waiting.confirm
        code = received
        return true
    }

    /** The code and verifier to exchange, once, and only with the server the person started from. */
    fun take(server: String, confirm: Boolean = false): AppCodeRequest? {
        val received = code ?: return null
        if (confirm != confirmCode) return null
        val waiting = pending
        cancel()
        return waiting?.takeIf { it.server == server }?.let { AppCodeRequest(received, it.verifier) }
    }

    fun cancel() {
        pending = null
        code = null
        confirmCode = false
    }

    fun save(): ArrayList<String>? = pending?.let {
        arrayListOf(it.verifier, it.state, it.server).apply { if (it.confirm) add("confirm") }
    }

    fun restore(saved: List<String>?) {
        if (pending != null || saved == null || saved.size !in 3..4) return
        pending = Pending(saved[0], saved[1], saved[2], saved.getOrNull(3) == "confirm")
    }
}
