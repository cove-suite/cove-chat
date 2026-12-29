package com.cove.chat.ui.screens

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import com.cove.chat.data.remote.PROTECTION_REQUIRED
import com.cove.chat.data.remote.SecurityApi
import com.cove.chat.ui.components.adminError
import com.cove.chat.ui.components.t

/** A server error of the sign-in settings or the browser sign-in, as display text. */
fun signInError(raw: String?): String = when (raw) {
    "auth.errors.invalid_code" -> t("That code is not right. Try again.")
    "auth.errors.app_code_invalid" -> t("That sign-in is no longer valid. Try again.")
    "auth.errors.passkey_failed" -> t("Couldn't sign in with a passkey. Try again.")
    "security.errors.passkeys_off" -> t("Passkeys are turned off on this server.")
    "security.errors.already_on" -> t("Two-step sign-in is already on.")
    "security.errors.not_on" -> t("Two-step sign-in is already off.")
    "security.errors.setup_expired" -> t("Setup took too long. Start again.")
    "security.errors.not_allowed" -> t("This account can't use two-step sign-in.")
    "security.errors.confirm_required" -> t("Confirm it's you first.")
    PROTECTION_REQUIRED -> t("Add a passkey or two-step sign-in first.")
    "auth.errors.sso_other_account" -> t("That's a different Cove account. Use the one you're signed in with.")
    "auth.errors.sso_failed", "auth.errors.session_failed" -> t("Single sign-on failed. Try again.")
    "auth.errors.password_off" -> t("Password sign-in is turned off on this server.")
    "auth.errors.sso_no_account" -> t("There is no account for you here yet. Ask your admin for one.")
    else -> adminError(raw ?: "Something went wrong.").let { if (UNKNOWN_KEY.matches(it)) t("Something went wrong.") else it }
}

/** What a change that asks "who are you" needs from this account. */
enum class PasswordStep {
    /** Type the password. */
    Ask,

    /** No password, and the server already counts this session as confirmed: send the change with an empty one. */
    Confirmed,

    /** No password and nothing to confirm with in the app: the change is made on the website. */
    Website
}

/** Only a server that says there is no password skips the field. */
fun passwordStep(hasPassword: Boolean?, confirmed: Boolean): PasswordStep = when {
    hasPassword != false -> PasswordStep.Ask
    confirmed -> PasswordStep.Confirmed
    else -> PasswordStep.Website
}

/** A sign-in key this app has no words for. */
private val UNKNOWN_KEY = Regex("(auth|security|sso)\\.[a-z0-9_.]+(: .*)?")

/** What the password dialog is for. */
sealed interface SecurityAction {
    data object TurnOn : SecurityAction
    data object TurnOff : SecurityAction
    data object NewCodes : SecurityAction
    data class RemovePasskey(val id: String, val name: String) : SecurityAction
}

/**
 * Turning two-step sign-in on and off, new recovery codes and removing a passkey. A view model so the dialogs
 * survive the activity being recreated; the password, key and codes are never written to saved state or disk.
 */
class SecurityViewModel : ViewModel() {
    var action by mutableStateOf<SecurityAction?>(null)
        private set
    var password by mutableStateOf("")

    /** What the server says about this account's password; null when it does not say. */
    var hasPassword by mutableStateOf<Boolean?>(null)

    /** The server counts this session as confirmed, which is all an account without a password needs. */
    var confirmed by mutableStateOf(false)
    val step: PasswordStep get() = passwordStep(hasPassword, confirmed)

    /** The web client, set while the server has single sign-on: where people without a password go instead. */
    var ssoWebsite by mutableStateOf<String?>(null)
    var secret by mutableStateOf<String?>(null)
        private set
    var uri by mutableStateOf("")
        private set
    var code by mutableStateOf("")
        private set

    /** New recovery codes, shown until [done]: the server never says them again. */
    var codes by mutableStateOf<List<String>?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set

    /** Goes up after every change the server accepted, so the pages reload. */
    var changed by mutableIntStateOf(0)
        private set

    val active: Boolean get() = action != null || codes != null

    fun ask(next: SecurityAction) {
        if (active) return
        action = next
    }

    fun close() {
        if (!busy) reset()
    }

    fun done() {
        codes = null
    }

    fun reset() {
        action = null
        password = ""
        secret = null
        uri = ""
        code = ""
        codes = null
        busy = false
        error = null
    }

    /** Takes what was typed; true when the sixth digit just arrived. */
    fun type(input: String): Boolean {
        val next = codeDigits(input)
        if (busy || next == code) return false
        code = next
        if (next.isNotEmpty()) error = null
        return next.length == 6
    }

    suspend fun submitPassword(api: SecurityApi) {
        val wanted = action ?: return
        val step = step
        val typed = if (step == PasswordStep.Ask) password else ""
        if (busy || step == PasswordStep.Website || (step == PasswordStep.Ask && typed.isEmpty())) return
        busy = true
        error = null
        val result: Result<Any> = when (wanted) {
            SecurityAction.TurnOn -> api.setupTwoFactor(typed).map {
                secret = it.secret
                uri = it.uri
            }
            SecurityAction.TurnOff -> api.disableTwoFactor(typed).map { finish() }
            SecurityAction.NewCodes -> api.newRecoveryCodes(typed).map { codes = it.codes; finish() }
            is SecurityAction.RemovePasskey -> api.removePasskey(wanted.id, typed).map { finish() }
        }
        busy = false
        result.fold(
            onSuccess = { password = "" },
            onFailure = {
                if (it.message == "security.errors.confirm_required") confirmed = false
                error = signInError(it.message)
            }
        )
    }

    suspend fun submitCode(api: SecurityApi) {
        if (busy || secret == null || code.length < 6) return
        busy = true
        error = null
        val result = api.enableTwoFactor(code)
        busy = false
        result.fold(
            onSuccess = { codes = it.codes; finish() },
            onFailure = {
                code = ""
                error = signInError(it.message)
                // The key is gone on the server: start again from the password.
                if (it.message == "security.errors.setup_expired") secret = null
            }
        )
    }

    private fun finish() {
        action = null
        password = ""
        secret = null
        uri = ""
        code = ""
        changed++
    }
}
