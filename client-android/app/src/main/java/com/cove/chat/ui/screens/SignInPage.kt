package com.cove.chat.ui.screens

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PersistableBundle
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cove.chat.CoveApp
import com.cove.chat.data.remote.PasskeyInfo
import com.cove.chat.data.remote.SecurityInfo
import com.cove.chat.data.remote.SsoProvider
import com.cove.chat.data.remote.providerName
import com.cove.chat.data.remote.webClientAddress
import com.cove.chat.data.remote.canAppSignIn
import com.cove.chat.data.remote.dueInstant
import com.cove.chat.data.remote.webOrigin
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveConfirmDialog
import com.cove.chat.ui.components.CoveDialog
import com.cove.chat.ui.components.CoveIconButton
import com.cove.chat.ui.components.CoveListRow
import com.cove.chat.ui.components.CoveTextField
import com.cove.chat.ui.components.DialogSize
import com.cove.chat.ui.components.ErrorBanner
import com.cove.chat.ui.components.FieldLabel
import com.cove.chat.ui.components.I18nToast
import com.cove.chat.ui.components.SectionHeader
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import dev.cove.kit.icons.CoveStyledIcons
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale
import kotlinx.coroutines.launch

/** Opens a web page in the browser; false when there is nothing to open it with. */
internal fun openInBrowser(context: Context, url: String): Boolean = try {
    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    true
} catch (_: ActivityNotFoundException) {
    false
}

internal fun openWebsite(context: Context, url: String) {
    if (!openInBrowser(context, url)) I18nToast.make(context, "No web browser found.", Toast.LENGTH_LONG).show()
}

/** A date of the server in the app language, "" when it cannot be read. */
internal fun signInDate(iso: String?, zone: ZoneId = ZoneId.systemDefault()): String =
    dueInstant(iso)?.let {
        DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(Locale.forLanguageTag(AppLanguage.code))
            .format(it.atZone(zone))
    }.orEmpty()

private fun passkeyDates(key: PasskeyInfo): String {
    val used = signInDate(key.lastUsedAt)
    return t(if (used.isEmpty()) "Added {date}" else "Added {date}, used {used}")
        .replace("{date}", signInDate(key.createdAt)).replace("{used}", used)
}

/** Copies a key or recovery codes, marked so the system does not show them in its clipboard preview. */
private fun copySecret(context: Context, text: String) {
    val clip = ClipData.newPlainText("Cove", text)
    // ClipDescription.EXTRA_IS_SENSITIVE, by name so it also reaches keyboards on older Android.
    clip.description.extras = PersistableBundle().apply { putBoolean("android.content.extra.IS_SENSITIVE", true) }
    (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(clip)
    I18nToast.make(context, "Copied", Toast.LENGTH_SHORT).show()
}

/** Settings > Sign-in: passkeys, two-step sign-in and single sign-on. */
@Composable
fun SignInPage() {
    val c = CoveTheme.extendedColors
    val app = CoveApp.instance
    val context = LocalContext.current
    val security = viewModel(key = "sign-in") { SecurityViewModel() }
    val twoFactor by app.serverFeatures.twoFactor.collectAsState()
    val passkeys by app.serverFeatures.passkeys.collectAsState()
    var info by remember { mutableStateOf<SecurityInfo?>(null) }
    var failed by remember { mutableStateOf(false) }
    var website by remember { mutableStateOf<String?>(null) }
    var addPasskey by remember { mutableStateOf(false) }
    var providers by remember { mutableStateOf<List<SsoProvider>>(emptyList()) }
    var ssoSite by remember { mutableStateOf<String?>(null) }
    var connect by remember { mutableStateOf(false) }
    var resumed by remember { mutableIntStateOf(0) }
    // Coming back from the browser shows a passkey added there.
    LifecycleResumeEffect(Unit) {
        resumed++
        onPauseOrDispose {}
    }
    LaunchedEffect(resumed, security.changed, passkeys) {
        app.apiClient.getVersion().onSuccess { v ->
            website = if (canAppSignIn(v.capabilities, v.appSignInUrl)) webOrigin(v.appSignInUrl) else null
            providers = v.signIn?.sso.orEmpty()
            ssoSite = webClientAddress(v.appSignInUrl, app.preferencesManager.serverUrl)
            security.ssoWebsite = ssoSite.takeIf { providers.isNotEmpty() }
        }
        app.apiClient.getSecurity().onSuccess { info = it; failed = false; security.hasPassword = it.hasPassword; security.confirmed = it.confirmed }.onFailure { failed = true }
    }

    Column(verticalArrangement = Arrangement.spacedBy(Spacing.md)) {
        if (failed && info == null) Text("Couldn't load your sign-in settings.", color = MaterialTheme.colorScheme.error, fontSize = CoveType.label.fontSize)
        val current = info ?: return@Column

        if (passkeys && (website != null || current.passkeys.isNotEmpty())) {
            SectionHeader("Passkeys", loading = false)
            Column(Modifier.fillMaxWidth().background(c.card, RoundedCornerShape(12.dp))) {
                current.passkeys.forEach { key ->
                    CoveListRow(
                        title = key.name,
                        subtitle = passkeyDates(key),
                        leading = { Icon(CoveStyledIcons.Lock, null, tint = c.textMuted, modifier = Modifier.size(22.dp)) },
                        trailing = {
                            CoveIconButton(CoveStyledIcons.Trash, "Remove passkey", { security.ask(SecurityAction.RemovePasskey(key.id, key.name)) })
                        },
                        contentPadding = PaddingValues(horizontal = Spacing.lg, vertical = Spacing.md)
                    )
                }
                if (website != null) {
                    CoveListRow(
                        title = "Add a passkey",
                        onClick = { addPasskey = true },
                        titleColor = MaterialTheme.colorScheme.primary,
                        leading = { Icon(CoveStyledIcons.Plus, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(22.dp)) },
                        contentPadding = PaddingValues(horizontal = Spacing.lg, vertical = Spacing.md)
                    )
                }
            }
        }

        if (twoFactor) {
            val on = current.twoFactor.enabled
            SectionHeader("Two-step sign-in", loading = false)
            Column(Modifier.fillMaxWidth().background(c.card, RoundedCornerShape(12.dp))) {
                CoveListRow(
                    title = "Authenticator app",
                    subtitle = t(if (on) "On" else "Off"),
                    leading = { Icon(CoveStyledIcons.Smartphone, null, tint = c.textMuted, modifier = Modifier.size(22.dp)) },
                    trailing = {
                        CoveButton(
                            if (on) "Turn off" else "Turn on",
                            { security.ask(if (on) SecurityAction.TurnOff else SecurityAction.TurnOn) },
                            variant = ButtonVariant.Outline, size = ButtonSize.Sm
                        )
                    },
                    contentPadding = PaddingValues(horizontal = Spacing.lg, vertical = Spacing.md)
                )
                if (on) {
                    CoveListRow(
                        title = "Recovery codes",
                        subtitle = t("{count} of 10 left").replace("{count}", current.twoFactor.recoveryLeft.toString()),
                        leading = { Icon(CoveStyledIcons.FileText, null, tint = c.textMuted, modifier = Modifier.size(22.dp)) },
                        trailing = {
                            CoveButton("New codes", { security.ask(SecurityAction.NewCodes) }, variant = ButtonVariant.Outline, size = ButtonSize.Sm)
                        },
                        contentPadding = PaddingValues(horizontal = Spacing.lg, vertical = Spacing.md)
                    )
                }
            }
            Text("Asks for a code from your authenticator app after your password.", color = c.textMuted, fontSize = CoveType.label.fontSize)
        }

        if (providers.isNotEmpty() && ssoSite != null) {
            SectionHeader("Single sign-on", loading = false)
            Column(Modifier.fillMaxWidth().background(c.card, RoundedCornerShape(12.dp))) {
                providers.forEach { provider ->
                    CoveListRow(
                        title = providerName(provider.name),
                        leading = { Icon(CoveStyledIcons.Lock, null, tint = c.textMuted, modifier = Modifier.size(22.dp)) },
                        contentPadding = PaddingValues(horizontal = Spacing.lg, vertical = Spacing.md)
                    )
                }
                CoveListRow(
                    title = "Connect or disconnect",
                    onClick = { connect = true },
                    titleColor = MaterialTheme.colorScheme.primary,
                    leading = { Icon(CoveStyledIcons.Globe, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(22.dp)) },
                    contentPadding = PaddingValues(horizontal = Spacing.lg, vertical = Spacing.md)
                )
            }
        }
    }

    if (addPasskey) {
        CoveConfirmDialog(
            title = "Add a passkey",
            message = "Passkeys are added on the server's website. Sign in there, then open Settings, Sign-in.",
            confirmLabel = "Open browser",
            onConfirm = {
                addPasskey = false
                website?.let { openWebsite(context, it) }
            },
            onDismiss = { addPasskey = false }
        )
    }
    if (connect) {
        CoveConfirmDialog(
            title = "Connect or disconnect",
            message = "This is done on the server's website. Sign in there, then open Settings, Sign-in.",
            confirmLabel = "Open browser",
            onConfirm = {
                connect = false
                ssoSite?.let { openWebsite(context, it) }
            },
            onDismiss = { connect = false }
        )
    }
    SecurityDialogs(security)
}

/** The password, setup and recovery-code dialogs of [state]. */
@Composable
fun SecurityDialogs(state: SecurityViewModel) {
    val codes = state.codes
    val action = state.action
    when {
        codes != null -> CodesDialog(codes, state::done)
        action != null && state.secret != null -> SetupDialog(state)
        action != null && state.step == PasswordStep.Website -> NoPasswordDialog(state)
        action != null -> PasswordDialog(state, action)
    }
}

@Composable
private fun DialogBody(content: @Composable () -> Unit) {
    Column(
        Modifier.verticalScroll(rememberScrollState()).padding(Spacing.lg),
        verticalArrangement = Arrangement.spacedBy(Spacing.md)
    ) { content() }
}

/** An account without a password is never asked for one: it confirms at its sign-in provider instead. */
@Composable
private fun NoPasswordDialog(state: SecurityViewModel) {
    CoveDialog(
        onDismiss = state::close,
        title = "No password on this account",
        size = DialogSize.Sm,
        footer = { CoveButton("Cancel", state::close, variant = ButtonVariant.Ghost, size = ButtonSize.Sm) }
    ) {
        // Once the server counts the session as confirmed, the dialog for the change itself takes over.
        DialogBody { ConfirmWithoutPassword { state.confirmed = true } }
    }
}

/** Where the web client is, for the changes an account without a password makes there. */
@Composable
private fun rememberWebsite(): String? {
    val app = CoveApp.instance
    val server = app.preferencesManager.serverUrl
    var website by remember { mutableStateOf(webClientAddress("", server)) }
    LaunchedEffect(Unit) { app.apiClient.getVersion().onSuccess { website = webClientAddress(it.appSignInUrl, server) } }
    return website
}

/** Stands in for the password field when there is no password and the app cannot confirm who this is. */
@Composable
internal fun NoPasswordNote() {
    val context = LocalContext.current
    val website = rememberWebsite()
    Text("No password? Make this change on the server's website.", color = CoveTheme.extendedColors.textMuted, fontSize = CoveType.label.fontSize)
    website?.let { CoveButton("Open browser", { openWebsite(context, it) }, variant = ButtonVariant.Outline, size = ButtonSize.Sm) }
}

@Composable
private fun PasswordDialog(state: SecurityViewModel, action: SecurityAction) {
    val c = CoveTheme.extendedColors
    val api = CoveApp.instance.apiClient
    val context = LocalContext.current
    fun send() {
        state.viewModelScope.launch { state.submitPassword(api) }
    }
    // Asked again here: a confirmation only lasts a few minutes.
    LaunchedEffect(Unit) { api.getSecurity().onSuccess { state.hasPassword = it.hasPassword; state.confirmed = it.confirmed } }
    val confirmed = state.step == PasswordStep.Confirmed
    val (title, message) = when (action) {
        SecurityAction.TurnOn -> "Set up two-step sign-in" to if (confirmed) "Confirmed it's you" else "Enter your password to continue."
        SecurityAction.TurnOff -> "Turn off two-step sign-in?" to "Signing in will only need your password."
        SecurityAction.NewCodes -> "Make new recovery codes?" to "Your old codes will stop working."
        is SecurityAction.RemovePasskey -> "Remove passkey" to "You won't be able to sign in with this passkey."
    }
    CoveDialog(
        onDismiss = state::close, title = title, size = DialogSize.Sm, showClose = false,
        footer = {
            CoveButton("Cancel", state::close, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = !state.busy)
            CoveButton("Continue", { send() }, size = ButtonSize.Sm, loading = state.busy, enabled = confirmed || state.password.isNotEmpty())
        }
    ) {
        DialogBody {
            if (action is SecurityAction.RemovePasskey) androidx.compose.material3.Text(action.name, style = CoveType.body, color = c.textPrimary, fontWeight = FontWeight.Medium)
            Text(message, color = c.textMuted, fontSize = CoveType.label.fontSize)
            state.error?.let { ErrorBanner(it) }
            if (!confirmed) {
                FieldLabel("Password")
                CoveTextField(
                    value = state.password,
                    onValueChange = { state.password = it },
                    password = true,
                    enabled = !state.busy,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go, autoCorrectEnabled = false),
                    keyboardActions = KeyboardActions(onGo = { send() })
                )
            }
            // The server did not say whether there is a password, and single sign-on accounts have none.
            val website = state.ssoWebsite
            if (website != null && state.hasPassword == null) {
                Text("No password? Make this change on the server's website.", color = c.textMuted, fontSize = CoveType.label.fontSize)
                CoveButton("Open browser", { openWebsite(context, website) }, variant = ButtonVariant.Outline, size = ButtonSize.Sm)
            }
        }
    }
}

@Composable
private fun SetupDialog(state: SecurityViewModel) {
    val c = CoveTheme.extendedColors
    val context = LocalContext.current
    val api = CoveApp.instance.apiClient
    val focus = remember { FocusRequester() }
    var noApp by remember { mutableStateOf(false) }
    val secret = state.secret ?: return
    fun send() {
        state.viewModelScope.launch { state.submitCode(api) }
    }
    CoveDialog(
        onDismiss = state::close, title = "Set up two-step sign-in", showClose = false, secure = true,
        footer = {
            CoveButton("Cancel", state::close, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = !state.busy)
            CoveButton("Turn on", { send() }, size = ButtonSize.Sm, loading = state.busy, enabled = state.code.length == 6)
        }
    ) {
        DialogBody {
            Text("1. Add this key to your authenticator app.", color = c.textPrimary, fontSize = CoveType.label.fontSize)
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                SelectionContainer {
                    androidx.compose.material3.Text(
                        secret.chunked(4).joinToString(" "),
                        color = c.textPrimary, style = CoveType.body, fontFamily = FontFamily.Monospace
                    )
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                com.cove.chat.ui.components.CoveCopyButton({ copySecret(context, secret) }, variant = ButtonVariant.Outline)
            }
            CoveButton(
                "Open authenticator app",
                {
                    noApp = !(state.uri.startsWith("otpauth://") && openInBrowser(context, state.uri))
                },
                variant = ButtonVariant.Outline, size = ButtonSize.Sm
            )
            if (noApp) Text("No authenticator app found. Install one, or copy the key into it.", color = MaterialTheme.colorScheme.error, fontSize = CoveType.label.fontSize)
            Text("2. Type the 6-digit code it shows.", color = c.textPrimary, fontSize = CoveType.label.fontSize)
            state.error?.let { ErrorBanner(it) }
            CodeBoxes(state.code, readOnly = state.busy, focus = focus, onDone = { send() }) { state.type(it) }
        }
    }
}

@Composable
private fun CodesDialog(codes: List<String>, onDone: () -> Unit) {
    val c = CoveTheme.extendedColors
    val context = LocalContext.current
    val text = codes.joinToString("\n")
    // Only "Done" closes it: the codes are never shown again.
    CoveDialog(
        onDismiss = {}, title = "Save your recovery codes", showClose = false, secure = true,
        footer = { CoveButton("Done", onDone, size = ButtonSize.Sm) }
    ) {
        DialogBody {
            Text("Each code works once. Keep them somewhere safe.", color = c.textMuted, fontSize = CoveType.label.fontSize)
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                SelectionContainer {
                    androidx.compose.material3.Text(text, color = c.textPrimary, style = CoveType.body, fontFamily = FontFamily.Monospace)
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                com.cove.chat.ui.components.CoveCopyButton({ copySecret(context, text) }, variant = ButtonVariant.Outline)
                CoveButton(
                    "Share",
                    {
                        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
                        context.startActivity(Intent.createChooser(send, null))
                    },
                    variant = ButtonVariant.Outline, size = ButtonSize.Sm
                )
            }
        }
    }
}
