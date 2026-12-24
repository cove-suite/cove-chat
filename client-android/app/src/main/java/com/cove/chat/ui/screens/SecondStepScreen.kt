package com.cove.chat.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewModelScope
import com.cove.chat.CoveApp
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveMark
import com.cove.chat.ui.components.CoveTextField
import com.cove.chat.ui.components.ErrorBanner
import com.cove.chat.ui.components.FieldLabel
import com.cove.chat.ui.components.OpenSourceFooter
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.theme.CoveShapes
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.ThemeSettings
import kotlinx.coroutines.launch

/** The second step of sign-in, shown by [LoginScreen] in place of the form. */
@Composable
fun SecondStepScreen(
    state: SecondStepViewModel,
    /** Signs in with a passkey through the browser; null when the server cannot do that. */
    onPasskey: (() -> Unit)? = null,
    passkeyBusy: Boolean = false,
    passkeyError: String? = null
) {
    val c = CoveTheme.extendedColors
    val focus = remember { FocusRequester() }
    fun send() {
        state.viewModelScope.launch { state.submit(CoveApp.instance.apiClient::secondStep) }
    }
    BackHandler { state.cancel() }
    LaunchedEffect(state.recovery) { if (state.takesCode) focus.requestFocus() }
    val passkey = onPasskey?.takeIf { state.takesPasskey }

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
            CoveMark(size = 72.dp)
            Spacer(Modifier.height(16.dp))
            Text(if (state.takesCode) "Enter your code" else "Use your passkey", color = c.textPrimary, fontSize = 24.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            Spacer(Modifier.height(8.dp))
            Text(
                when {
                    !state.takesCode -> "Sign in with a passkey instead."
                    state.recovery -> "Type one of your recovery codes."
                    else -> "Open your authenticator app and type the 6-digit code."
                },
                color = c.textMuted, fontSize = CoveType.body.fontSize, textAlign = TextAlign.Center
            )
            Spacer(Modifier.height(24.dp))

            (state.error ?: passkeyError)?.let { ErrorBanner(it, Modifier.padding(bottom = 16.dp)) }

            if (!state.takesCode) {
                passkey?.let {
                    CoveButton("Sign in with a passkey", it, Modifier.fillMaxWidth(), size = ButtonSize.Lg, loading = passkeyBusy)
                }
            } else if (state.recovery) {
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    FieldLabel("Recovery code")
                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                        CoveTextField(
                            value = state.code,
                            onValueChange = { state.type(it) },
                            modifier = Modifier.focusRequester(focus),
                            enabled = !state.busy,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Go, autoCorrectEnabled = false),
                            keyboardActions = KeyboardActions(onGo = { send() })
                        )
                    }
                }
                Spacer(Modifier.height(16.dp))
                CoveButton(
                    text = "Log In",
                    onClick = { send() },
                    modifier = Modifier.fillMaxWidth(),
                    size = ButtonSize.Lg,
                    loading = state.busy,
                    enabled = state.code.isNotBlank()
                )
            } else {
                CodeBoxes(state.code, readOnly = state.busy, focus = focus, onDone = { send() }) { if (state.type(it)) send() }
                if (state.busy) {
                    Spacer(Modifier.height(16.dp))
                    CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                }
            }

            Spacer(Modifier.height(16.dp))
            if (state.takesCode) {
                LinkText(if (state.recovery) "Use your authenticator app" else "Use a recovery code", !state.busy) { state.switchMode() }
                passkey?.let { LinkText("Sign in with a passkey instead", !state.busy && !passkeyBusy, it) }
            } else {
                LinkText("Back", !passkeyBusy) { state.cancel() }
            }
        }
        if (!imeVisible) OpenSourceFooter(Modifier.align(Alignment.BottomCenter))
    }
}

@Composable
private fun LinkText(text: String, enabled: Boolean, onClick: () -> Unit) {
    Text(
        text,
        color = MaterialTheme.colorScheme.primary,
        fontSize = CoveType.label.fontSize,
        fontWeight = FontWeight.Medium,
        modifier = Modifier.clickable(enabled = enabled, onClick = onClick).padding(8.dp)
    )
}

/** One number field drawn as six boxes, left to right in every language. */
@Composable
internal fun CodeBoxes(code: String, readOnly: Boolean, focus: FocusRequester, onDone: () -> Unit, onChange: (String) -> Unit) {
    val c = CoveTheme.extendedColors
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        BasicTextField(
            // The cursor stays at the end: the boxes give nowhere to move it.
            value = TextFieldValue(code, TextRange(code.length)),
            onValueChange = { onChange(it.text) },
            readOnly = readOnly,
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done, autoCorrectEnabled = false),
            keyboardActions = KeyboardActions(onDone = { onDone() }),
            modifier = Modifier
                .widthIn(max = 304.dp)
                .fillMaxWidth()
                .focusRequester(focus)
                .semantics { contentType = ContentType.SmsOtpCode },
            decorationBox = { inner ->
                Box {
                    Box(Modifier.size(1.dp).alpha(0f)) { inner() }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        repeat(6) { i ->
                            val active = i == code.length
                            Box(
                                Modifier
                                    .weight(1f)
                                    .height(52.dp)
                                    .clip(CoveShapes.md)
                                    .background(if (ThemeSettings.dark) c.popover else c.card)
                                    .border(if (active) 2.dp else 1.dp, if (active) MaterialTheme.colorScheme.primary else c.input, CoveShapes.md),
                                contentAlignment = Alignment.Center
                            ) {
                                androidx.compose.material3.Text(
                                    code.getOrNull(i)?.toString().orEmpty(),
                                    color = c.textPrimary, fontSize = 20.sp, fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }
            }
        )
    }
}
