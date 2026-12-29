package com.cove.chat.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import com.cove.chat.CoveApp
import com.cove.chat.data.remote.ApiException
import com.cove.chat.data.remote.AppSignIn
import com.cove.chat.data.remote.SecurityProvider
import com.cove.chat.data.remote.providerName
import com.cove.chat.data.remote.ssoStartUrl
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import kotlinx.coroutines.launch

/** The providers an account without a password can confirm itself at, from this app. */
fun confirmProviders(providers: List<SecurityProvider>, server: String): List<SecurityProvider> =
    providers.filter { it.connected && ssoStartUrl(server, it.id) != null }

/**
 * Stands in for the password field for an account that has none (web `ConfirmWithoutPassword`). The app has no
 * passkeys of its own, so it confirms through a linked sign-in provider in the browser; an account with none makes
 * the change on the server's website. The server decides what counts as confirmed; [onConfirmed] only asks again.
 */
@Composable
internal fun ConfirmWithoutPassword(onConfirmed: () -> Unit) {
    val app = CoveApp.instance
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val c = CoveTheme.extendedColors
    val server = app.preferencesManager.serverUrl
    var providers by remember { mutableStateOf<List<SecurityProvider>?>(null) }
    var waiting by remember { mutableStateOf(AppSignIn.confirming) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        providers = app.apiClient.getSecurity().getOrNull()?.let { confirmProviders(it.sso, server) }.orEmpty()
    }
    LaunchedEffect(AppSignIn.code) {
        val request = AppSignIn.take(server, confirm = true) ?: return@LaunchedEffect
        waiting = false
        // Not this dialog's scope: once started, the move to the new session finishes even if the dialog closes.
        app.appScope.launch {
            app.apiClient.confirmSignIn(request)
                .onSuccess { onConfirmed() }
                .onFailure { error = signInError((it as? ApiException)?.message) }
        }
    }

    val list = providers ?: return
    if (list.isEmpty()) {
        NoPasswordNote()
        return
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
        Text("This account has no password. Confirm it's you.", color = c.textMuted, fontSize = CoveType.label.fontSize)
        if (waiting) {
            Text("Finish signing in in your browser.", color = c.textMuted, fontSize = CoveType.label.fontSize)
            CoveButton("Cancel", { AppSignIn.cancel(); waiting = false }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
        } else {
            list.forEach { provider ->
                CoveButton(
                    t("Continue with {name}").replace("{name}", providerName(provider.name)),
                    {
                        error = null
                        val address = AppSignIn.beginSsoConfirm(server, provider.id) ?: return@CoveButton
                        scope.launch {
                            if (openInBrowser(context, address)) waiting = true
                            else {
                                AppSignIn.cancel()
                                error = "No web browser found."
                            }
                        }
                    },
                    Modifier.fillMaxWidth(), variant = ButtonVariant.Outline
                )
            }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = CoveType.label.fontSize) }
    }
}
