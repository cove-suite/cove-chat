package com.cove.chat.data.remote

import com.cove.chat.data.model.ErrorBody
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class SecondStepRequest(val challenge: String, val code: String)

/** `GET /api/me/security`, as far as this app shows it. */
@Serializable
data class SecurityInfo(@SerialName("two_factor") val twoFactor: TwoFactorInfo = TwoFactorInfo())

@Serializable
data class TwoFactorInfo(val enabled: Boolean = false)

/** The password was right and the account also wants a code. The message deliberately leaves the challenge out. */
class SecondStepRequiredException(val challenge: String) : Exception("auth.errors.second_step_required")

/** The challenge of a "code wanted" answer to a sign-in, or null for every other error. */
fun secondStepChallenge(status: Int, body: ErrorBody?): String? =
    body?.takeIf { status == 403 && it.error == "auth.errors.second_step_required" }?.challenge?.takeIf { it.isNotBlank() }
