package com.cove.chat.ui.screens

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.cove.chat.CoveApp
import com.cove.chat.data.model.MyEmail
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveSwitch
import com.cove.chat.ui.components.CoveTextField
import com.cove.chat.ui.components.ErrorBanner
import com.cove.chat.ui.components.FormField
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.adm
import com.cove.chat.ui.components.ltr
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Motion
import com.cove.chat.ui.theme.Spacing
import com.cove.chat.ui.theme.rememberReducedMotion
import dev.cove.kit.icons.CoveStyledIcons
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Settings > Notifications > Email: my own address, the code that confirms it and when an email goes out. The
 * address and the password typed for it are only held while the page is open.
 */
@Composable
internal fun EmailAlertsSection() {
    val c = CoveTheme.extendedColors
    val api = CoveApp.instance.apiClient
    val scope = rememberCoroutineScope()
    val reduced = rememberReducedMotion()
    var mine by remember { mutableStateOf<MyEmail?>(null) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var changing by remember { mutableStateOf(false) }
    var address by remember { mutableStateOf("") }
    var asking by remember { mutableStateOf<String?>(null) }
    var kept by remember { mutableStateOf<String?>(null) }
    var sentAt by remember { mutableStateOf<Long?>(null) }
    var code by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) { api.getMyEmail().fold({ mine = it }, { loadError = EmailLogic.error(it.message) }) }

    suspend fun send(to: String, password: String): Result<Unit> = api.setMyEmail(to, password, AppLanguage.code).map {
        mine = it
        kept = password
        sentAt = System.currentTimeMillis()
        changing = false
        code = ""
        error = null
    }

    fun resend(to: String) {
        val password = kept
        if (password == null) {
            asking = to
            return
        }
        busy = true
        scope.launch {
            send(to, password).onFailure {
                if (EmailLogic.needsConfirm(it.message)) asking = to else error = EmailLogic.error(it.message)
            }
            busy = false
        }
    }

    fun change(enabled: Boolean? = null, wait: Int? = null, onlyDirect: Boolean? = null) {
        val before = mine ?: return
        mine = before.copy(
            enabled = enabled ?: before.enabled, waitMinutes = wait ?: before.waitMinutes, onlyDirect = onlyDirect ?: before.onlyDirect
        )
        error = null
        scope.launch {
            api.updateMyEmail(enabled, wait, onlyDirect).fold({ mine = it }, { mine = before; error = EmailLogic.error(it.message) })
        }
    }

    fun remove() {
        busy = true
        scope.launch {
            api.deleteMyEmail().fold(
                { mine = MyEmail(); address = ""; code = ""; kept = null; sentAt = null; changing = false; error = null },
                { error = EmailLogic.error(it.message) }
            )
            busy = false
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(AccountSpacing.inner)) {
        GroupLabel(adm("email.title"))
        val data = mine
        if (data == null) {
            loadError?.let { ErrorBanner(it) } ?: Loading()
        } else {
            AnimatedContent(
                targetState = EmailLogic.step(data, changing),
                transitionSpec = {
                    fadeIn(Motion.move(reduced, Motion.FAST)) togetherWith fadeOut(Motion.move(reduced, Motion.QUICK))
                },
                label = "email step"
            ) { step ->
                Column(verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                    when (step) {
                        EmailStep.Add -> FieldGroup {
                            EmailRow(CoveStyledIcons.AtSign, adm("email.switch"), adm("email.about"))
                            GroupDivider()
                            Column(Modifier.padding(Spacing.md), verticalArrangement = Arrangement.spacedBy(Spacing.md)) {
                                FormField(adm("email.address")) {
                                    CoveTextField(
                                        address, { address = it; error = null },
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, autoCorrectEnabled = false)
                                    )
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                                    CoveButton(
                                        adm("email.send_code"), size = ButtonSize.Sm, enabled = EmailLogic.validAddress(address),
                                        onClick = { asking = address.trim() }
                                    )
                                    if (changing) CoveButton(adm("email.cancel"), { changing = false; error = null }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
                                }
                            }
                        }

                        EmailStep.Code -> CodeStep(
                            data.address, code, busy, sentAt, error,
                            onCode = { typed ->
                                val digits = typed.filter(Char::isDigit).take(6)
                                if (digits != code) {
                                    code = digits
                                    error = null
                                    if (digits.length == 6 && !busy) {
                                        busy = true
                                        scope.launch {
                                            api.confirmMyEmail(digits).fold(
                                                { mine = it; kept = null; code = "" },
                                                {
                                                    code = ""
                                                    // A code that ran out can be asked for again at once.
                                                    if (it.message == "email.errors.code_expired") sentAt = null
                                                    error = EmailLogic.error(it.message)
                                                }
                                            )
                                            busy = false
                                        }
                                    }
                                }
                            },
                            onResend = { resend(data.address) },
                            onChange = { changing = true; address = data.address; error = null },
                            onRemove = { remove() }
                        )

                        EmailStep.On -> {
                            FieldGroup {
                                EmailRow(CoveStyledIcons.AtSign, adm("email.switch"), ltr(data.address)) {
                                    CoveSwitch(data.enabled, { change(enabled = it) })
                                }
                                GroupDivider()
                                EmailRow(CoveStyledIcons.Clock, adm("email.wait"), adm("email.wait_hint")) {
                                    WaitPicker(data.waitMinutes) { change(wait = it) }
                                }
                                GroupDivider()
                                EmailRow(CoveStyledIcons.Bell, adm("email.only_direct"), null) {
                                    CoveSwitch(data.onlyDirect, { change(onlyDirect = it) })
                                }
                            }
                            if (data.problem == "refused") ErrorBanner(adm("email.refused"))
                            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                                CoveButton(adm("email.change_address"), { changing = true; address = data.address; error = null }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
                                CoveButton(adm("email.remove_address"), { remove() }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, loading = busy)
                            }
                        }
                    }
                    // The code card shows its own.
                    if (step != EmailStep.Code) error?.let { ErrorBanner(it) }
                }
            }
            Text(adm("email.private"), color = c.textMuted, style = CoveType.caption, modifier = Modifier.padding(horizontal = Spacing.xs))
        }
    }

    asking?.let { to ->
        StepUpDialog(
            title = adm("email.send_code"),
            description = adm("email.send_description", "address" to ltr(to)),
            confirmLabel = adm("email.send_code"),
            onDismiss = { asking = null }
        ) { password, _ -> send(to, password) }
    }
}

@Composable
private fun CodeStep(
    address: String, code: String, busy: Boolean, sentAt: Long?, error: String?,
    onCode: (String) -> Unit, onResend: () -> Unit, onChange: () -> Unit, onRemove: () -> Unit
) {
    val c = CoveTheme.extendedColors
    val focus = remember { FocusRequester() }
    var left by remember { mutableIntStateOf(0) }
    LaunchedEffect(sentAt) {
        do {
            left = EmailLogic.secondsLeft(sentAt, System.currentTimeMillis())
            delay(500)
        } while (left > 0)
    }
    FieldGroup {
        Column(Modifier.fillMaxWidth().padding(Spacing.lg), verticalArrangement = Arrangement.spacedBy(Spacing.md)) {
            Text(adm("email.check_title"), color = c.textPrimary, style = CoveType.body, fontWeight = FontWeight.SemiBold)
            Text(adm("email.check_text", "address" to ltr(address)), color = c.textMuted, style = CoveType.label)
            CodeBoxes(code, readOnly = busy, focus = focus, onDone = {}, onChange = onCode)
            error?.let { ErrorBanner(it) }
            CoveButton(
                if (left > 0) adm("email.resend_in", "seconds" to left.toString()) else adm("email.resend"),
                onResend, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = left == 0 && !busy
            )
        }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
        CoveButton(adm("email.change_address"), onChange, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = !busy)
        CoveButton(adm("email.remove_address"), onRemove, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = !busy)
    }
}

/** A row of the email group: icon, text that may wrap, and the control at the end. */
@Composable
internal fun EmailRow(icon: ImageVector, title: String, caption: String?, trailing: @Composable () -> Unit = {}) {
    val c = CoveTheme.extendedColors
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = Spacing.md, vertical = Spacing.sm),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.md)
    ) {
        Icon(icon, null, tint = c.textMuted, modifier = Modifier.size(20.dp))
        Column(Modifier.weight(1f)) {
            Text(title, color = c.textPrimary, style = CoveType.body, fontWeight = FontWeight.Medium)
            if (caption != null) Text(caption, color = c.textMuted, style = CoveType.label)
        }
        trailing()
    }
}

@Composable
private fun WaitPicker(minutes: Int, onPick: (Int) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        CoveButton(EmailLogic.waitLabel(minutes), { open = true }, variant = ButtonVariant.Outline, size = ButtonSize.Sm)
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            EmailLogic.WAIT_CHOICES.forEach { choice ->
                DropdownMenuItem(
                    text = { Text(EmailLogic.waitLabel(choice)) },
                    onClick = { open = false; if (choice != minutes) onPick(choice) },
                    trailingIcon = if (choice == minutes) {
                        { Icon(CoveStyledIcons.Check, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp)) }
                    } else null
                )
            }
        }
    }
}
