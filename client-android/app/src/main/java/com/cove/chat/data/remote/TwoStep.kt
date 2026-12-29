package com.cove.chat.data.remote

import com.cove.chat.data.model.ErrorBody
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class SecondStepRequest(val challenge: String, val code: String)

/** `GET /api/me/security`. Servers without passkeys leave out [passkeys] and [protection]. */
@Serializable
data class SecurityInfo(
    @SerialName("two_factor") val twoFactor: TwoFactorInfo = TwoFactorInfo(),
    val passkeys: List<PasskeyInfo> = emptyList(),
    val protection: Protection = Protection(),
    /** False for an account made by single sign-on; null when the server does not say. */
    @SerialName("has_password") val hasPassword: Boolean? = null,
    /** True while this session can make changes without a password, for an account that has none. */
    val confirmed: Boolean = false,
    /** The server's sign-in providers, and which ones this account is linked to. */
    val sso: List<SecurityProvider> = emptyList()
)

@Serializable
data class SecurityProvider(val id: String, val name: String = "", val connected: Boolean = false)

@Serializable
data class TwoFactorInfo(val enabled: Boolean = false, @SerialName("recovery_left") val recoveryLeft: Int = 0)

@Serializable
data class PasskeyInfo(
    val id: String,
    val name: String = "",
    @SerialName("created_at") val createdAt: String = "",
    @SerialName("last_used_at") val lastUsedAt: String? = null
)

/** Whether the server wants this account to add two-step sign-in or a passkey, and by when. */
@Serializable
data class Protection(val required: Boolean = false, @SerialName("due_at") val dueAt: String? = null)

/** Holds the key of a two-step setup; not a data class, so it never ends up in a printed string. */
@Serializable
class TwoFactorSetup(val secret: String, val uri: String = "")

@Serializable
class RecoveryCodes(@SerialName("recovery_codes") val codes: List<String>)

@Serializable
class CodeRequest(val code: String)

/** The signed-in person's own sign-in protection. */
interface SecurityApi {
    suspend fun setupTwoFactor(password: String): Result<TwoFactorSetup>
    suspend fun enableTwoFactor(code: String): Result<RecoveryCodes>
    suspend fun disableTwoFactor(password: String): Result<Unit>
    suspend fun newRecoveryCodes(password: String): Result<RecoveryCodes>
    suspend fun removePasskey(id: String, password: String): Result<Unit>
}

/** The password was right and the account also wants a second step. The message deliberately leaves the challenge out. */
class SecondStepRequiredException(val challenge: String, val methods: List<String> = listOf("code")) :
    Exception("auth.errors.second_step_required")

/** The challenge of a "second step wanted" answer to a sign-in, or null for every other error. */
fun secondStepChallenge(status: Int, body: ErrorBody?): String? =
    body?.takeIf { status == 403 && it.error == "auth.errors.second_step_required" }?.challenge?.takeIf { it.isNotBlank() }

/** How the second step can be done; a server that does not say means a code. */
fun secondStepMethods(body: ErrorBody?): List<String> = body?.methods?.takeIf { it.isNotEmpty() } ?: listOf("code")
