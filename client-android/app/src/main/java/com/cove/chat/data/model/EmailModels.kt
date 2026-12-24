package com.cove.chat.data.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** `GET /api/me/email`: my own email alerts. [address] is empty when none was added; only I ever see it. */
@Serializable
data class MyEmail(
    val address: String = "",
    val confirmed: Boolean = false,
    val enabled: Boolean = false,
    @SerialName("wait_minutes") val waitMinutes: Int = 60,
    @SerialName("only_direct") val onlyDirect: Boolean = true,
    /** "refused" after the mail server refused the address. */
    val problem: String = ""
)

/** `GET /api/admin/email`. The mail password is never returned, only whether there is one. */
@Serializable
data class EmailServer(
    val enabled: Boolean = false,
    val host: String = "",
    val port: Int = 0,
    val security: String = "starttls",
    val username: String = "",
    val from: String = "",
    @SerialName("server_url") val serverUrl: String = "",
    @SerialName("has_password") val hasPassword: Boolean = false,
    /** When a test mail went out with exactly the saved settings. */
    @SerialName("tested_at") val testedAt: String? = null
)

@Serializable
data class EmailTestSent(@SerialName("sent_at") val sentAt: String = "")
