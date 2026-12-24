package com.cove.chat.ui.screens

import com.cove.chat.ui.theme.CoveType
import dev.cove.kit.icons.CoveStyledIcons
import androidx.compose.material3.MaterialTheme
import androidx.compose.foundation.layout.size
import com.cove.chat.ui.components.ButtonSize
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import com.cove.chat.ui.components.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.CoveApp
import com.cove.chat.data.model.LoginRequest
import com.cove.chat.data.model.RegisterRequest
import com.cove.chat.data.model.ServerInfo
import com.cove.chat.data.solveCaptcha
import com.cove.chat.data.remote.SecondStepRequiredException
import com.cove.chat.data.remote.AppSignIn
import com.cove.chat.data.remote.canAppSignIn
import com.cove.chat.data.remote.SignInMethods
import com.cove.chat.data.remote.loginLayout
import com.cove.chat.data.remote.providerName
import com.cove.chat.ui.components.t
import androidx.compose.runtime.saveable.rememberSaveable
import com.cove.chat.ui.components.ButtonVariant
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import com.cove.chat.ui.components.adm
import com.cove.chat.ui.components.adminError
import androidx.compose.runtime.LaunchedEffect
import com.cove.chat.ui.components.ErrorBanner
import com.cove.chat.ui.components.FieldLabel
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveDialog
import com.cove.chat.ui.components.MarkdownDocument
import androidx.compose.material3.Checkbox
import com.cove.chat.ui.components.CoveTextField
import com.cove.chat.ui.components.OpenSourceFooter
import com.cove.chat.ui.theme.CoveTheme
import kotlinx.coroutines.launch

/**
 * Login + register, matching `client-web` LoginPage / RegisterPage (reference: design-reference/02-login.png,
 * 03-register.png). Registration signs the user in straight away like the web flow does.
 * An account with two-step sign-in gets the code step ([SecondStepScreen]) in place of the form.
 *
 * @param onLoginSuccess called once a Bearer token is stored and the socket is connecting.
 * @param onChangeServer returns to the first-run server step (the web desktop "Connecting to … Change" footer).
 */
@Composable
fun LoginScreen(onLoginSuccess: () -> Unit, onChangeServer: () -> Unit) {
    val app = CoveApp.instance
    val api = app.apiClient
    val prefs = app.preferencesManager
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    val c = CoveTheme.extendedColors

    var isRegister by remember { mutableStateOf(false) }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var inviteCode by remember { mutableStateOf("") }
    var serverInfo by remember { mutableStateOf<ServerInfo?>(null) }
    // Sign-up proof-of-work: solved in the background as soon as the register form shows and the server asks for it.
    var captchaPayload by remember { mutableStateOf<String?>(null) }
    var captchaFailed by remember { mutableStateOf(false) }
    var captchaAttempt by remember { mutableStateOf(0) }
    // Holds the code step's challenge in memory only.
    val second = viewModel { SecondStepViewModel() }

    // Passkeys: the browser does the signing in and comes back with a one-time code.
    val context = LocalContext.current
    val browser = viewModel { AppSignInViewModel() }
    var appSignInUrl by remember { mutableStateOf<String?>(null) }
    var signIn by remember { mutableStateOf<SignInMethods?>(null) }
    var formOpen by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        api.getVersion().onSuccess { v ->
            appSignInUrl = v.appSignInUrl.takeIf { canAppSignIn(v.capabilities, it) }
            signIn = v.signIn
        }
    }
    // Not in the effect's own coroutine: taking the code restarts the effect.
    LaunchedEffect(AppSignIn.code) { browser.viewModelScope.launch { browser.exchange(prefs.serverUrl, api::appLogin) } }
    val usePasskey = appSignInUrl?.let { address -> { browser.start(prefs.serverUrl, address) { openInBrowser(context, it) } } }
    LaunchedEffect(second.signedIn, browser.signedIn) {
        if (second.signedIn || browser.signedIn) {
            app.webSocketManager.connect()
            onLoginSuccess()
        }
    }
    LaunchedEffect(second.expired) {
        if (second.expired) {
            error = "That took too long. Enter your password again."
            second.expired = false
        }
    }

    // The register form depends on the server's sign-up policy. A failed lookup leaves the plain form and the server decides.
    LaunchedEffect(isRegister) { if (isRegister) serverInfo = api.getServerInfo().getOrNull() }
    val mode = serverInfo?.takeIf { !it.needsOwner }?.registrationMode
    val needsInvite = isRegister && mode == "invite_only"
    val registrationClosed = isRegister && mode == "closed"
    val needsCaptcha = isRegister && serverInfo?.let { it.captchaRequired && !it.needsOwner } == true
    // A privacy notice has to be accepted before the account is created; the server refuses without its version.
    val notice = serverInfo?.privacyNotice?.takeIf { isRegister && it.version.isNotBlank() }
    var noticeAccepted by remember { mutableStateOf(false) }
    var noticeOpen by remember { mutableStateOf(false) }
    LaunchedEffect(needsCaptcha, captchaAttempt) {
        captchaPayload = null
        captchaFailed = false
        if (needsCaptcha) {
            val solved = api.getCaptchaChallenge().getOrNull()?.let { withContext(Dispatchers.Default) { solveCaptcha(it) } }
            if (solved != null) captchaPayload = solved else captchaFailed = true
        }
    }

    fun submit() {
        if (loading || registrationClosed || (needsCaptcha && captchaPayload == null) || (notice != null && !noticeAccepted)) return
        if (username.isBlank() || password.isBlank()) {
            error = "Please enter both username and password."
            return
        }
        loading = true
        error = null
        browser.clearError()
        scope.launch {
            val name = username.trim()
            val result = if (isRegister) {
                api.register(RegisterRequest(name, password, inviteCode.trim().ifEmpty { null }.takeIf { needsInvite }, captchaPayload.takeIf { needsCaptcha }, notice?.version.takeIf { noticeAccepted })).fold(
                    onSuccess = { api.login(LoginRequest(name, password)) },
                    onFailure = { Result.failure(it) }
                )
            } else {
                api.login(LoginRequest(name, password))
            }
            loading = false
            result.fold(
                onSuccess = {
                    app.webSocketManager.connect()
                    onLoginSuccess()
                },
                onFailure = {
                    if (it is SecondStepRequiredException) {
                        second.start(it.challenge, it.methods)
                        return@fold
                    }
                    error = signInError(it.message ?: "Authentication failed.")
                    // A solution is single use, so a rejected sign-up needs a fresh one.
                    if (isRegister && needsCaptcha) captchaAttempt++
                }
            )
        }
    }

    if (second.challenge != null) {
        SecondStepScreen(second, usePasskey, browser.busy, browser.error)
        return
    }

    if (noticeOpen && notice != null) {
        CoveDialog(
            onDismiss = { noticeOpen = false },
            title = "Privacy notice",
            footer = { CoveButton("Close", onClick = { noticeOpen = false }) }
        ) {
            Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp)) {
                Row {
                    Text("Version", color = c.textMuted, fontSize = CoveType.caption.fontSize)
                    Spacer(Modifier.size(4.dp))
                    Text(notice.version, color = c.textMuted, fontSize = CoveType.caption.fontSize)
                }
                Spacer(Modifier.height(8.dp))
                MarkdownDocument(notice.text.take(70_000), color = c.textPrimary, linkColor = CoveTheme.extendedColors.link, fontSize = CoveType.label.fontSize)
            }
        }
    }

    val layout = loginLayout(signIn, prefs.serverUrl)
    val providers = if (isRegister) emptyList() else layout.providers
    // Something already typed keeps the form in place when the server's answer arrives late.
    val showForm = providers.isEmpty() || formOpen || username.isNotEmpty() || password.isNotEmpty()

    @Composable
    fun passkeyButton(action: () -> Unit) {
        CoveButton(
            text = "Sign in with a passkey",
            onClick = action,
            modifier = Modifier.fillMaxWidth(),
            variant = ButtonVariant.Outline,
            size = ButtonSize.Lg,
            loading = browser.busy,
            enabled = !loading
        )
    }

    BoxWithConstraints(
        Modifier
            .fillMaxSize()
            .background(c.chatCanvas)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
    ) {
        val imeVisible = WindowInsets.ime.getBottom(LocalDensity.current) > 0
        Column(
            Modifier
                .fillMaxWidth()
                .heightIn(min = maxHeight)
                .verticalScroll(rememberScrollState())
                .padding(start = 24.dp, end = 24.dp, top = 16.dp, bottom = if (imeVisible) 16.dp else 88.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            com.cove.chat.ui.components.CoveMark(size = 72.dp)
            Spacer(Modifier.height(16.dp))
            Text(
                if (isRegister) "Create an account" else "Welcome back!",
                color = c.textPrimary, fontSize = 24.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center
            )
            Spacer(Modifier.height(8.dp))
            Text(
                if (isRegister) "Join Cove and start chatting." else "We're so excited to see you again!",
                color = c.textMuted, fontSize = CoveType.body.fontSize, textAlign = TextAlign.Center
            )
            Spacer(Modifier.height(24.dp))

            if (registrationClosed) ErrorBanner(adm("auth.errors.registration_closed"), Modifier.padding(bottom = 16.dp))
            (error ?: browser.error)?.let {
                ErrorBanner(it, Modifier.padding(bottom = 16.dp))
            }

            if (providers.isNotEmpty()) {
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    providers.forEach { provider ->
                        CoveButton(
                            text = t("Continue with {name}").replace("{name}", providerName(provider.name)),
                            onClick = {
                                error = null
                                browser.startSso(prefs.serverUrl, provider.id) { openInBrowser(context, it) }
                            },
                            modifier = Modifier.fillMaxWidth(),
                            size = ButtonSize.Lg,
                            enabled = !loading && !browser.busy,
                            singleLine = true
                        )
                    }
                    usePasskey?.let { passkeyButton(it) }
                }
                Spacer(Modifier.height(16.dp))
                if (showForm) {
                    OrDivider()
                    Spacer(Modifier.height(16.dp))
                } else {
                    Text(
                        if (layout.passwordsOff) "Server owner" else "Use a username and password",
                        color = MaterialTheme.colorScheme.primary,
                        fontSize = CoveType.label.fontSize,
                        fontWeight = FontWeight.Medium,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.clickable { formOpen = true }.padding(vertical = 4.dp)
                    )
                }
            }

            if (showForm) {
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    FieldLabel("Username", required = true)
                    CoveTextField(
                        value = username,
                        onValueChange = { username = it },
                        enabled = !loading,
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Text, imeAction = ImeAction.Next, autoCorrectEnabled = false
                        ),
                        keyboardActions = KeyboardActions(onNext = { focus.moveFocus(FocusDirection.Down) })
                    )
                }
                Spacer(Modifier.height(16.dp))
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    FieldLabel("Password", required = true)
                    CoveTextField(
                        value = password,
                        onValueChange = { password = it },
                        enabled = !loading,
                        password = true,
                        revealed = showPassword,
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Password, imeAction = if (needsInvite) ImeAction.Next else ImeAction.Go, autoCorrectEnabled = false
                        ),
                        keyboardActions = KeyboardActions(onGo = { submit() }, onNext = { focus.moveFocus(FocusDirection.Down) }),
                        trailing = {
                            Icon(
                                imageVector = if (showPassword) CoveStyledIcons.EyeOff else CoveStyledIcons.Eye,
                                contentDescription = if (showPassword) "Hide password" else "Show password",
                                tint = c.textMuted,
                                modifier = Modifier.clickable { showPassword = !showPassword }
                            )
                        }
                    )
                }

                if (needsInvite) {
                    Spacer(Modifier.height(16.dp))
                    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        FieldLabel(adm("auth.invite_code"), required = true)
                        CoveTextField(
                            value = inviteCode,
                            onValueChange = { inviteCode = it },
                            enabled = !loading,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text, imeAction = ImeAction.Go, autoCorrectEnabled = false),
                            keyboardActions = KeyboardActions(onGo = { submit() })
                        )
                    }
                }

                if (needsCaptcha) {
                    Spacer(Modifier.height(16.dp))
                    CaptchaStatus(solved = captchaPayload != null, failed = captchaFailed, onRetry = { captchaAttempt++ })
                }

                if (notice != null) {
                    Spacer(Modifier.height(16.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = noticeAccepted, onCheckedChange = { noticeAccepted = it }, enabled = !loading, colors = androidx.compose.material3.CheckboxDefaults.colors(uncheckedColor = CoveTheme.extendedColors.input))
                        Text("I have read and accept the privacy notice", color = c.textPrimary, fontSize = CoveType.label.fontSize, modifier = Modifier.weight(1f))
                    }
                    Text(
                        "Read the privacy notice",
                        color = MaterialTheme.colorScheme.primary,
                        fontSize = CoveType.label.fontSize,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.padding(start = 12.dp).clickable { noticeOpen = true }
                    )
                }

                Spacer(Modifier.height(16.dp))
                CoveButton(
                    text = if (isRegister) "Continue" else "Log In",
                    onClick = { submit() },
                    modifier = Modifier.fillMaxWidth(),
                    size = ButtonSize.Lg,
                    loading = loading,
                    enabled = !registrationClosed && (!needsInvite || inviteCode.isNotBlank()) && (!needsCaptcha || captchaPayload != null) && (notice == null || noticeAccepted)
                )

                // With providers the passkey button is above, next to theirs.
                if (!isRegister && providers.isEmpty() && usePasskey != null) {
                    Spacer(Modifier.height(16.dp))
                    OrDivider()
                    Spacer(Modifier.height(16.dp))
                    passkeyButton(usePasskey)
                }

                Spacer(Modifier.height(16.dp))
                if (isRegister || !layout.passwordsOff) Row(horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                    if (!isRegister) Text("Need an account? ", color = c.textMuted, fontSize = CoveType.label.fontSize)
                    Text(
                        text = if (isRegister) "Already have an account?" else "Register",
                        color = MaterialTheme.colorScheme.primary,
                        fontSize = CoveType.label.fontSize,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.clickable(enabled = !loading) {
                            isRegister = !isRegister
                            error = null
                        }
                    )
                }
                }

                Spacer(Modifier.height(24.dp))
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        "Connecting to: ${prefs.serverUrl}",
                        color = c.textMuted.copy(alpha = 0.6f),
                        fontSize = CoveType.caption.fontSize,
                        fontStyle = FontStyle.Italic,
                        modifier = Modifier.weight(1f)
                    )
                    Text(
                        "Change",
                        color = MaterialTheme.colorScheme.primary,
                        fontSize = CoveType.caption.fontSize,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.clickable { AppSignIn.cancel(); onChangeServer() }.padding(start = 8.dp)
                    )
            }
        }
        if (!imeVisible) OpenSourceFooter(Modifier.align(Alignment.BottomCenter))
    }
}

@Composable
private fun OrDivider() {
    val c = CoveTheme.extendedColors
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f).height(1.dp).background(c.border))
        Text("or", color = c.textMuted, fontSize = CoveType.label.fontSize, modifier = Modifier.padding(horizontal = 12.dp))
        Box(Modifier.weight(1f).height(1.dp).background(c.border))
    }
}
