package com.cove.chat.ui.screens

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cove.chat.CoveApp
import com.cove.chat.data.remote.ApiStandard
import com.cove.chat.data.remote.Protection
import com.cove.chat.data.remote.ProtectionGate
import com.cove.chat.data.remote.ProtectionState
import com.cove.chat.data.remote.canAppSignIn
import com.cove.chat.data.remote.dueInstant
import com.cove.chat.data.remote.protectionGate
import com.cove.chat.data.remote.webOrigin
import com.cove.chat.security.AppLock
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveDialog
import com.cove.chat.ui.components.CoveMark
import com.cove.chat.ui.components.DialogSize
import com.cove.chat.ui.components.I18nToast
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * "Protect your account" around the whole app: a dialog while there is time left, and in place of [content] once
 * the date has passed or the server refuses a request for it. It asks over HTTP, so it needs no socket.
 */
@Composable
fun ProtectionHost(content: @Composable () -> Unit) {
    val app = CoveApp.instance
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val state = ProtectionState
    val security = viewModel(key = "protection") { SecurityViewModel() }
    var now by remember { mutableStateOf(Instant.now()) }
    var website by remember { mutableStateOf<String?>(null) }
    var twoFactor by remember { mutableStateOf(false) }

    LifecycleResumeEffect(Unit) {
        state.check()
        onPauseOrDispose {}
    }
    LaunchedEffect(state.session) { security.reset() }
    LaunchedEffect(state.session, state.checks, security.changed) {
        if (!state.signedIn) return@LaunchedEffect
        val session = state.session
        val version = app.apiClient.getVersion().getOrNull() ?: return@LaunchedEffect
        twoFactor = ApiStandard.hasCapability(version.capabilities, "two_factor")
        website = if (canAppSignIn(version.capabilities, version.appSignInUrl)) webOrigin(version.appSignInUrl) else null
        if (twoFactor || website != null) app.apiClient.getSecurity().onSuccess { state.update(session, it.protection) }
        else state.update(session, Protection())
        now = Instant.now()
    }
    // A socket the server closes or refuses may mean the time is up.
    LaunchedEffect(Unit) { app.webSocketManager.connectionState.collect { up -> if (!up) state.check() } }

    val gate = if (state.signedIn) protectionGate(state.info, state.blocked, state.dismissed, now) else ProtectionGate.None
    // Ask again when the last day starts and when the time is up.
    LaunchedEffect(state.info) {
        val due = dueInstant(state.info?.dueAt) ?: return@LaunchedEffect
        for (moment in listOf(due.minus(Duration.ofDays(1)), due)) {
            val wait = Duration.between(Instant.now(), moment).toMillis()
            if (wait <= 0) continue
            delay(wait + 1_000)
            now = Instant.now()
            state.check()
        }
    }
    // While it shows, notice a passkey or two-step sign-in added elsewhere.
    var gated by remember { mutableStateOf(false) }
    LaunchedEffect(gate != ProtectionGate.None) {
        if (gate == ProtectionGate.None) {
            // The socket was refused while the account was gated: connect again without waiting.
            if (gated && state.signedIn) {
                app.webSocketManager.connect()
                app.webSocketManager.reconnectNow()
            }
            gated = false
            return@LaunchedEffect
        }
        gated = true
        while (true) {
            delay(15_000)
            state.check()
        }
    }

    if (gate != ProtectionGate.Block) content()
    if (AppLock.locked) return

    @Composable
    fun choices() {
        website?.let { address ->
            CoveButton("Add a passkey", {
                if (!openInBrowser(context, address)) I18nToast.make(context, "No web browser found.", Toast.LENGTH_LONG).show()
            }, Modifier.fillMaxWidth())
        }
        if (twoFactor) {
            CoveButton("Use an app", { security.ask(SecurityAction.TurnOn) }, Modifier.fillMaxWidth(), variant = ButtonVariant.Outline)
        }
    }
    val c = CoveTheme.extendedColors
    val message = dueInstant(state.info?.dueAt)?.takeIf { gate != ProtectionGate.Block }?.let {
        t("This server asks you to add a passkey or two-step sign-in by {date}.").replace("{date}", signInDate(state.info?.dueAt))
    } ?: t("This server asks you to add a passkey or two-step sign-in before you can go on.")
    val passkeyHint = "A passkey is added in your web browser. Come back here afterwards."

    when (gate) {
        ProtectionGate.Block -> Column(
            Modifier.fillMaxSize().background(c.chatCanvas).statusBarsPadding().navigationBarsPadding()
                .verticalScroll(rememberScrollState()).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(Spacing.md, Alignment.CenterVertically),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            CoveMark(size = 72.dp)
            Text("Protect your account", color = c.textPrimary, fontSize = 24.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            Text(message, color = c.textMuted, fontSize = CoveType.body.fontSize, textAlign = TextAlign.Center)
            if (website != null) Text(passkeyHint, color = c.textMuted, fontSize = CoveType.label.fontSize, textAlign = TextAlign.Center)
            choices()
            CoveButton("Sign out", {
                scope.launch {
                    app.apiClient.logout()
                    app.signOutLocally()
                }
            }, Modifier.fillMaxWidth(), variant = ButtonVariant.Ghost)
        }
        ProtectionGate.Ask, ProtectionGate.AskNow -> if (!security.active) {
            val later = gate == ProtectionGate.Ask
            CoveDialog(
                onDismiss = { if (later) state.dismissed = true },
                title = "Protect your account", size = DialogSize.Sm, showClose = false
            ) {
                Column(
                    Modifier.verticalScroll(rememberScrollState()).padding(Spacing.lg),
                    verticalArrangement = Arrangement.spacedBy(Spacing.md)
                ) {
                    Text(message, color = c.textMuted, fontSize = CoveType.body.fontSize)
                    if (website != null) Text(passkeyHint, color = c.textMuted, fontSize = CoveType.label.fontSize)
                    choices()
                    if (later) CoveButton("Later", { state.dismissed = true }, Modifier.fillMaxWidth(), variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
                }
            }
        }
        ProtectionGate.None -> Unit
    }
    // Outside the gate's own branches: the recovery codes stay up after two-step sign-in lifts the gate.
    SecurityDialogs(security)
}
