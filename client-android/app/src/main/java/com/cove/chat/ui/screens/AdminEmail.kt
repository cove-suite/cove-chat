package com.cove.chat.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import com.cove.chat.CoveApp
import com.cove.chat.data.model.EmailServer
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveChoiceList
import com.cove.chat.ui.components.CoveSwitch
import com.cove.chat.ui.components.CoveTextField
import com.cove.chat.ui.components.FormField
import com.cove.chat.ui.components.SectionHeader
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.adm
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import dev.cove.kit.icons.CoveStyledIcons

/** Server admin > Config > Email alerts: the mail server, for the owner and admins. */
@Composable
internal fun EmailServerCard() {
    val api = CoveApp.instance.apiClient
    val context = LocalContext.current
    val c = CoveTheme.extendedColors
    val server = rememberLoader { api.adminEmail() }
    SectionHeader(adm("email.admin.title"))
    server.Await { saved ->
        var current by remember { mutableStateOf(saved) }
        var form by remember { mutableStateOf(EmailForm.of(saved)) }
        var to by remember { mutableStateOf("") }
        // The settings of the last test from this card, and when it went out.
        var sent by remember { mutableStateOf<Pair<EmailForm, String>?>(null) }
        var testing by remember { mutableStateOf(false) }
        var saving by remember { mutableStateOf(false) }
        LaunchedEffect(Unit) { api.getMyEmail().onSuccess { if (it.confirmed && to.isEmpty()) to = it.address } }

        fun took(answer: EmailServer) {
            current = answer
            form = EmailForm.of(answer)
        }

        FieldGroup {
            EmailRow(CoveStyledIcons.AtSign, adm("email.admin.title"), adm("email.admin.about")) {
                CoveSwitch(form.enabled, { form = form.copy(enabled = it) })
            }
            GroupDivider()
            Column(Modifier.padding(Spacing.md), verticalArrangement = Arrangement.spacedBy(Spacing.md)) {
                EmailInput(adm("email.admin.host"), form.host, KeyboardType.Uri) { form = form.copy(host = it) }
                EmailInput(adm("email.admin.port"), form.port, KeyboardType.Number) { form = form.copy(port = it.filter(Char::isDigit).take(5)) }
                FormField(adm("email.admin.security")) {
                    CoveChoiceList(
                        listOf("starttls" to "STARTTLS", "tls" to "TLS", "none" to adm("email.admin.security_none")), form.security
                    ) { form = form.copy(security = it) }
                }
                EmailInput(adm("email.admin.username"), form.username, KeyboardType.Email) { form = form.copy(username = it) }
                FormField(
                    adm("email.admin.password"),
                    hint = when {
                        EmailLogic.passwordNeededAgain(form, current) -> adm("email.admin.password_again")
                        current.hasPassword -> adm("email.admin.password_saved")
                        else -> null
                    }
                ) {
                    CoveTextField(
                        form.password, { form = form.copy(password = it) }, password = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false)
                    )
                }
                EmailInput(adm("email.admin.from"), form.from, KeyboardType.Email) { form = form.copy(from = it) }
                EmailInput(adm("email.admin.server_url"), form.serverUrl, KeyboardType.Uri) { form = form.copy(serverUrl = it) }
                EmailInput(adm("email.admin.to"), to, KeyboardType.Email) { to = it }
                CoveButton(adm("email.admin.test"), { testing = true }, variant = ButtonVariant.Outline, enabled = EmailLogic.validAddress(to))

                val testedAt = sent?.takeIf { it.first.tested() == form.tested() }?.second
                    ?: current.testedAt?.takeIf { EmailLogic.isTested(form, current, null) }
                testedAt?.let { Text(adm("email.admin.tested", "time" to EmailLogic.time(it)), color = c.textMuted, style = CoveType.caption) }
                if (form.enabled && !EmailLogic.isTested(form, current, sent?.first)) {
                    Text(adm("email.errors.test_first"), color = c.textMuted, style = CoveType.caption)
                }
                CoveButton(adm("common.save"), { saving = true }, enabled = EmailLogic.canSave(form, current, sent?.first))
            }
        }

        if (testing) {
            val tried = form
            StepUpDialog(
                title = adm("email.admin.test"), description = adm("admin.config.confirm_description"),
                confirmLabel = adm("email.admin.test"), onDismiss = { testing = false }
            ) { password, _ ->
                api.adminTestEmail(EmailLogic.request(tried, password, to)).map {
                    sent = tried to it.sentAt
                    toast(context, adm("email.admin.test_sent"))
                }
            }
        }
        if (saving) {
            StepUpDialog(
                title = adm("admin.config.confirm_title"), description = adm("admin.config.confirm_description"),
                confirmLabel = adm("common.save"), onDismiss = { saving = false }
            ) { password, _ ->
                api.adminSaveEmail(EmailLogic.request(form, password)).map {
                    took(it)
                    toast(context, adm("admin.config.saved"))
                }
            }
        }
    }
}

@Composable
private fun EmailInput(label: String, value: String, type: KeyboardType, onChange: (String) -> Unit) {
    FormField(label) {
        CoveTextField(value, onChange, keyboardOptions = KeyboardOptions(keyboardType = type, autoCorrectEnabled = false))
    }
}
