package com.cove.chat.ui.screens

import com.cove.chat.data.model.EmailServer
import com.cove.chat.data.model.MyEmail
import com.cove.chat.ui.components.adm
import com.cove.chat.ui.components.adminError
import com.cove.chat.ui.components.t
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** What the mail server card holds. [password] stays empty to keep the saved one. */
data class EmailForm(
    val enabled: Boolean = false,
    val host: String = "",
    val port: String = "587",
    val security: String = "starttls",
    val username: String = "",
    val password: String = "",
    val from: String = "",
    val serverUrl: String = ""
) {
    /** What a test mail proves: everything but the switch. */
    fun tested(): EmailForm = copy(
        enabled = false, host = host.trim(), username = username.trim(), from = from.trim(), serverUrl = serverUrl.trim()
    )

    companion object {
        fun of(server: EmailServer) = EmailForm(
            enabled = server.enabled, host = server.host, port = if (server.port == 0) "587" else server.port.toString(),
            security = server.security.ifEmpty { "starttls" }, username = server.username, from = server.from,
            serverUrl = server.serverUrl
        )
    }
}

enum class EmailStep { Add, Code, On }

object EmailLogic {
    /** How long "Send it again" waits after a code went out. */
    const val RESEND_SECONDS = 60
    val WAIT_CHOICES = listOf(15, 60, 240, 1440)

    fun step(mine: MyEmail, changing: Boolean): EmailStep = when {
        changing || mine.address.isEmpty() -> EmailStep.Add
        !mine.confirmed -> EmailStep.Code
        else -> EmailStep.On
    }

    fun validAddress(value: String): Boolean = Regex("^[^\\s@<>]+@[^\\s@<>]+$").matches(value.trim()) && value.trim().length <= 254

    fun waitLabel(minutes: Int): String = when (minutes) {
        15 -> adm("email.wait_15")
        240 -> adm("email.wait_240")
        1440 -> adm("email.wait_1440")
        else -> adm("email.wait_60")
    }

    fun secondsLeft(sentAtMs: Long?, nowMs: Long): Int =
        if (sentAtMs == null) 0 else ((sentAtMs + RESEND_SECONDS * 1000L - nowMs + 999) / 1000).toInt().coerceIn(0, RESEND_SECONDS)

    /** A server answer as display text. */
    fun error(raw: String?): String = when {
        raw == null -> t("Something went wrong.")
        raw.startsWith("security.") -> signInError(raw)
        else -> adminError(raw).let { if (it.startsWith("email.errors.")) t("Something went wrong.") else it }
    }

    /** True when the password dialog should ask (again) instead of showing [raw] in place. */
    fun needsConfirm(raw: String?): Boolean = raw == "security.errors.confirm_required" || raw == "admin.errors.password_invalid"

    /** Settings the config list leaves to the email card. */
    fun ownCard(key: String): Boolean = key.startsWith("email.") && key != "email.allow_private"

    /** The changes to send; [password] is the admin's own, [to] only goes with a test. */
    fun request(form: EmailForm, password: String, to: String? = null): JsonObject = buildJsonObject {
        put("enabled", form.enabled)
        put("host", form.host.trim())
        put("port", form.port.toIntOrNull() ?: 0)
        put("security", form.security)
        put("username", form.username.trim())
        put("from", form.from.trim())
        put("server_url", form.serverUrl.trim())
        if (form.password.isNotEmpty()) put("smtp_password", form.password)
        put("password", password)
        if (to != null) put("to", to.trim())
    }

    /** A test went out with exactly these settings, saved ([server]) or since the card opened ([sent]). */
    fun isTested(form: EmailForm, server: EmailServer, sent: EmailForm?): Boolean =
        sent?.tested() == form.tested() || (server.testedAt != null && EmailForm.of(server).tested() == form.tested())

    /** Email can only be switched on with tested settings. */
    fun canSave(form: EmailForm, server: EmailServer, sent: EmailForm?): Boolean =
        form != EmailForm.of(server) && (!form.enabled || isTested(form, server, sent))

    /** A saved password is not carried over to another server, port or user name. */
    fun passwordNeededAgain(form: EmailForm, server: EmailServer): Boolean = server.hasPassword && form.password.isEmpty() &&
        EmailForm.of(server).let { form.host.trim() != it.host || form.port != it.port || form.username.trim() != it.username }

    fun time(iso: String, zone: ZoneId = ZoneId.systemDefault()): String = runCatching {
        OffsetDateTime.parse(iso).atZoneSameInstant(zone).format(DateTimeFormatter.ofLocalizedDateTime(FormatStyle.SHORT))
    }.getOrDefault(iso)
}
