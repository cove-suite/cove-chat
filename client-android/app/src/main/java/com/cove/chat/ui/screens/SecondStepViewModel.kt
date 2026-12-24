package com.cove.chat.ui.screens

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import com.cove.chat.data.model.AuthUser
import com.cove.chat.data.remote.ApiException
import com.cove.chat.ui.components.adminError

private const val CODE_LENGTH = 6

/** The digits of [input] as ASCII, so a Persian or Arabic keyboard works too; at most six. */
internal fun codeDigits(input: String): String =
    input.mapNotNull { Character.digit(it, 10).takeIf { d -> d >= 0 } }.take(CODE_LENGTH).joinToString("")

/**
 * The "Enter your code" step of sign-in. A view model so it survives the activity being recreated; nothing here is
 * ever written to saved state or disk.
 */
class SecondStepViewModel : ViewModel() {
    /** Non-null while the code step is showing. */
    var challenge by mutableStateOf<String?>(null)
        private set
    var code by mutableStateOf("")
        private set
    var methods by mutableStateOf(listOf("code"))
        private set

    /** False when the account can only use a passkey here: then there are no boxes. */
    val takesCode: Boolean get() = "code" in methods || "passkey" !in methods
    val takesPasskey: Boolean get() = "passkey" in methods
    var recovery by mutableStateOf(false)
        private set
    var busy by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set

    /** Set when the server no longer accepts the challenge: the password step says why. */
    var expired by mutableStateOf(false)
    var signedIn by mutableStateOf(false)
        private set

    fun start(challenge: String, methods: List<String> = listOf("code")) {
        cancel()
        this.methods = methods
        this.challenge = challenge
    }

    /** Back to the password step. */
    fun cancel() {
        challenge = null
        code = ""
        recovery = false
        busy = false
        error = null
    }

    fun switchMode() {
        if (busy) return
        recovery = !recovery
        code = ""
        error = null
    }

    /** Takes what was typed; true when the sixth digit just arrived and the code should be sent. */
    fun type(input: String): Boolean {
        if (busy) return false
        val next = if (recovery) input.take(32) else codeDigits(input)
        if (next == code) return false
        code = next
        if (next.isNotEmpty()) error = null
        return !recovery && next.length == CODE_LENGTH
    }

    suspend fun submit(send: suspend (challenge: String, code: String) -> Result<AuthUser>) {
        val sent = challenge ?: return
        val value = if (recovery) code.trim() else code
        if (busy || value.isEmpty() || (!recovery && value.length < CODE_LENGTH)) return
        busy = true
        error = null
        val result = send(sent, value)
        // A success counts even after Back: the session already exists and its token is stored.
        if (result.isSuccess) {
            signedIn = true
            return
        }
        if (challenge != sent) return
        busy = false
        val failure = result.exceptionOrNull()
        when {
            failure?.message == "auth.errors.challenge_expired" -> {
                cancel()
                expired = true
            }
            (failure as? ApiException)?.status == 429 -> error = "Too many wrong codes. Try again in a few minutes."
            failure?.message == "auth.errors.invalid_code" -> {
                error = "That code is not right. Try again."
                if (!recovery) code = ""
            }
            else -> error = adminError(failure?.message ?: "Authentication failed.")
        }
    }
}
