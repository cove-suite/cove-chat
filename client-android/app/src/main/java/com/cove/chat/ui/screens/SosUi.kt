package com.cove.chat.ui.screens

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.CoveApp
import com.cove.chat.R
import com.cove.chat.location.DeviceLocation
import com.cove.chat.sos.SendPhase
import com.cove.chat.sos.SosFlowRequest
import com.cove.chat.sos.SosLogic
import com.cove.chat.sos.SosManager
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.CoveTextField
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.filled
import com.cove.chat.ui.components.rtlRun
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.Spacing
import dev.cove.kit.icons.CoveStyledIcons
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// SOS on Android: the send flow (hold, then a countdown), the active bar and the shared bits. The rules live in
// [SosLogic]; the words are in I18nSos.kt. Matches the approved designs `sos-android.png` and `sos-active.png`.

/** The SOS red: a deep red on light screens, a softer coral on dark ones. Always paired with an icon and a label. */
internal object SosPalette {
    @Composable fun red(): Color = if (CoveTheme.extendedColors.dark) Color(0xFFE8736E) else Color(0xFF9B2C26)
    @Composable fun onRed(): Color = if (CoveTheme.extendedColors.dark) Color(0xFF2B100F) else Color.White
}

/** The life-buoy mark. */
@Composable
internal fun BuoyIcon(tint: Color, size: androidx.compose.ui.unit.Dp, modifier: Modifier = Modifier) {
    Icon(painterResource(R.drawable.ic_cove_life_buoy), null, tint = tint, modifier = modifier.size(size))
}

/** Opens the dialler with [uri] filled in. It never places the call and needs no permission. */
internal fun dial(context: Context, uri: String) {
    runCatching { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse(uri)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

internal fun clockText(ms: Long): String = java.text.DateFormat.getTimeInstance(java.text.DateFormat.SHORT).format(java.util.Date(ms))

// ── The active bar ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * "SOS is on" on every screen while my SOS runs: who it goes to, how long is left, and "I'm safe", "+1 hour"
 * and "Sent by mistake". Draws nothing when no SOS is on. Handles the status bar itself, so the screen under it does not.
 */
@Composable
internal fun SosActiveBar(modifier: Modifier = Modifier) {
    val state by SosManager.active.collectAsState()
    val contacts by SosManager.contacts.collectAsState()
    val locationOff by SosManager.locationOff.collectAsState()
    val context = LocalContext.current
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(state?.id) {
        while (state != null) {
            now = System.currentTimeMillis()
            // Without the location service nothing else notices that the time ran out.
            SosManager.tick(context, now)
            delay(15_000)
        }
    }
    val bar = SosLogic.bar(state, now) ?: return
    val red = SosPalette.red()
    val onRed = SosPalette.onRed()
    var busy by remember { mutableStateOf(false) }
    val toast = { text: String -> com.cove.chat.ui.components.I18nToast.make(context, text, android.widget.Toast.LENGTH_SHORT).show() }
    Column(modifier.fillMaxWidth().background(red).statusBarsPadding().padding(horizontal = Spacing.md, vertical = 10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            BuoyIcon(onRed, 24.dp)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                // Line 1: "SOS is on · 59 min left". Line 2: who it goes to, on one line.
                Text(rtlRun(t("SOS is on") + " · " + SosLogic.leftText(bar.untilMs, now, AppLanguage.code)), color = onRed, fontWeight = FontWeight.Bold, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val who = SosLogic.recipients(contacts)
                val line = if (locationOff) rtlRun(t("No location is shared: location access is off."))
                else if (who.isBlank()) rtlRun(t("Sharing your live location with your emergency contacts."))
                else filled("Sharing your live location with {names}", "names" to who)
                Text(line, color = onRed, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        // One row, three equal buttons: "I'm safe" is the only filled one.
        Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            BarButton("I'm safe", filled = true, red = red, onRed = onRed, enabled = !busy, modifier = Modifier.weight(1f)) {
                busy = true
                SosManager.safe(context) { ok -> busy = false; if (!ok) toast("Couldn't end the SOS. Try again.") }
            }
            if (bar.canExtend) BarButton("+1 hour", filled = false, red = red, onRed = onRed, enabled = !busy, modifier = Modifier.weight(1f)) {
                SosManager.extend { r -> r.onFailure { toast(it.message ?: "Couldn't add an hour.") } }
            }
            BarButton("Sent by mistake", filled = false, red = red, onRed = onRed, enabled = !busy, modifier = Modifier.weight(1f)) {
                busy = true
                SosManager.cancel(context) { ok -> busy = false; if (!ok) toast("Couldn't end the SOS. Try again.") }
            }
        }
    }
}

@Composable
private fun BarButton(label: String, filled: Boolean, red: Color, onRed: Color, enabled: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val shape = RoundedCornerShape(10.dp)
    Box(
        modifier.heightIn(min = 40.dp).clip(shape)
            .then(if (filled) Modifier.background(onRed) else Modifier.border(1.dp, onRed, shape))
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(horizontal = 6.dp),
        contentAlignment = Alignment.Center
    ) { Text(if (AppLanguage.languageTextIsRtl(AppLanguage.code)) rtlRun(t(label)) else isolate(t(label)), color = if (filled) red else onRed, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center) }
}

// ── The send flow ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Shows the send flow while [SosFlowRequest] asks for it (the Safety screen, the quick-settings tile or the home-screen
 * shortcut). Nothing is sent from here without the 2 second hold and the 5 second countdown.
 */
@Composable
internal fun SosSendHost() {
    if (!SosFlowRequest.open) return
    val active by SosManager.active.collectAsState()
    val context = LocalContext.current
    LaunchedEffect(Unit) { SosManager.refresh(context) }
    // An SOS that is already on has its controls in the bar.
    if (SosLogic.isActive(active, System.currentTimeMillis())) {
        LaunchedEffect(Unit) { SosFlowRequest.open = false }
        return
    }
    SosSendScreen(onClose = { SosFlowRequest.open = false })
}

@Composable
private fun SosSendScreen(onClose: () -> Unit) {
    val c = CoveTheme.extendedColors
    val red = SosPalette.red()
    val context = LocalContext.current
    val prefs = CoveApp.instance.preferencesManager
    val contacts by SosManager.contacts.collectAsState()
    val loaded by SosManager.loaded.collectAsState()
    val settings by SosManager.settings.collectAsState()
    val scope = rememberCoroutineScope()
    var note by remember { mutableStateOf(prefs.sosNote) }
    var phase by remember { mutableStateOf(SendPhase.Hold) }
    var countdownStart by remember { mutableLongStateOf(0L) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var error by remember { mutableStateOf<String?>(null) }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { }
    val names = SosLogic.recipients(contacts)
    val canSend = SosLogic.canSend(contacts)
    val emergency = SosLogic.emergencyUri(settings.emergencyNumber)

    /** The hold is done: the location permission is asked now (once), and the countdown starts. */
    fun beginCountdown() {
        error = null
        prefs.sosNote = note
        if (!DeviceLocation.hasPermission(context)) permission.launch(DeviceLocation.PERMISSIONS)
        countdownStart = System.currentTimeMillis()
        now = countdownStart
        phase = SendPhase.Countdown
    }

    fun send() {
        if (phase == SendPhase.Sending) return
        phase = SendPhase.Sending
        scope.launch {
            SosManager.start(context, note).fold(
                onSuccess = { onClose() },
                onFailure = { error = it.message ?: t("The SOS could not be sent."); phase = SendPhase.Hold }
            )
        }
    }

    LaunchedEffect(phase, countdownStart) {
        if (phase != SendPhase.Countdown) return@LaunchedEffect
        while (true) {
            now = System.currentTimeMillis()
            if (SosLogic.countdownDone(countdownStart, now)) { send(); break }
            delay(100)
        }
    }
    BackHandler { if (phase == SendPhase.Countdown) phase = SendPhase.Hold else if (phase == SendPhase.Hold) onClose() }

    Box(
        Modifier.fillMaxSize().background(c.chatCanvas).pointerInput(Unit) { detectTapGestures { } }
            .statusBarsPadding().navigationBarsPadding().imePadding()
    ) {
        if (phase == SendPhase.Hold) {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                BuoyIcon(red, 36.dp)
                Spacer(Modifier.height(12.dp))
                Text("Send SOS", color = c.textPrimary, fontWeight = FontWeight.Bold, fontSize = 24.sp)
                Spacer(Modifier.height(8.dp))
                if (!loaded) CircularProgressIndicator(color = red, strokeWidth = 2.dp, modifier = Modifier.padding(24.dp).size(28.dp))
                else if (!canSend) {
                    Text(
                        "No one has agreed to be your emergency contact yet. Add someone in Settings > Safety. Each person has to agree before your SOS can reach them.",
                        color = c.textMuted, fontSize = 15.sp, textAlign = TextAlign.Center
                    )
                } else {
                    Text(
                        filled("Press and hold for 2 seconds. Your live location and message go to {names}.", "names" to names),
                        color = c.textMuted, fontSize = 15.sp, textAlign = TextAlign.Center
                    )
                    Spacer(Modifier.height(16.dp))
                    CoveTextField(
                        note, { note = SosLogic.cleanNote(it) }, Modifier.fillMaxWidth(), placeholder = "Message (optional)", singleLine = false, height = 76.dp
                    )
                    Spacer(Modifier.height(28.dp))
                    HoldButton(red, onComplete = { beginCountdown() })
                    Spacer(Modifier.height(16.dp))
                    Text("Let go to stop.", color = c.textMuted, fontSize = 14.sp)
                }
                error?.let { Text(it, color = red, fontSize = 14.sp, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 12.dp)) }
                if (settings.emergencyNumber.isNotBlank()) {
                    Spacer(Modifier.height(16.dp))
                    CallRow(settings.emergencyNumber, red) { emergency?.let { dial(context, it) } }
                }
                Spacer(Modifier.height(16.dp))
                Text(
                    "Close", color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 16.sp,
                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button, onClick = onClose).padding(horizontal = 24.dp, vertical = 12.dp)
                )
            }
        } else {
            Column(Modifier.fillMaxSize().padding(horizontal = 24.dp, vertical = 16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Spacer(Modifier.height(24.dp))
                BuoyIcon(red, 36.dp)
                Spacer(Modifier.height(12.dp))
                Text("Sending SOS in", color = c.textPrimary, fontWeight = FontWeight.Bold, fontSize = 24.sp)
                Spacer(Modifier.height(24.dp))
                Box(Modifier.size(190.dp).border(8.dp, red, CircleShape), contentAlignment = Alignment.Center) {
                    if (phase == SendPhase.Sending) CircularProgressIndicator(color = red, strokeWidth = 3.dp, modifier = Modifier.size(48.dp))
                    else Text(SosLogic.countdownLeft(countdownStart, now).toString(), color = red, fontWeight = FontWeight.Bold, fontSize = 88.sp)
                }
                Spacer(Modifier.height(24.dp))
                Text(
                    filled("To {names} with your live location for 1 hour and your message.", "names" to names),
                    color = c.textPrimary, fontSize = 15.sp, textAlign = TextAlign.Center
                )
                if (note.isNotBlank()) Text("\"${note.trim()}\"", color = c.textMuted, fontSize = 14.sp, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 8.dp))
                if (settings.emergencyNumber.isNotBlank()) {
                    Spacer(Modifier.height(16.dp))
                    CallRow(settings.emergencyNumber, red) { emergency?.let { dial(context, it) } }
                }
                Spacer(Modifier.weight(1f))
                Box(
                    Modifier.fillMaxWidth().height(64.dp).clip(RoundedCornerShape(16.dp)).background(c.accent).border(1.dp, c.border, RoundedCornerShape(16.dp))
                        .clickable(enabled = phase == SendPhase.Countdown, role = Role.Button) { phase = SendPhase.Hold },
                    contentAlignment = Alignment.Center
                ) { Text("Cancel", color = c.textPrimary, fontWeight = FontWeight.Bold, fontSize = 20.sp) }
                Text(
                    "Send now", color = red, fontWeight = FontWeight.SemiBold, fontSize = 15.sp,
                    modifier = Modifier.padding(top = 8.dp).clip(RoundedCornerShape(8.dp)).clickable(enabled = phase == SendPhase.Countdown, role = Role.Button) { send() }.padding(horizontal = 24.dp, vertical = 12.dp)
                )
            }
        }
    }
}

/** "Call 112 / Cove does not call for you": opens the dialler, nothing more. */
@Composable
private fun CallRow(number: String, red: Color, onClick: () -> Unit) {
    val c = CoveTheme.extendedColors
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(c.card).border(1.dp, c.border, RoundedCornerShape(14.dp))
            .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(CoveStyledIcons.Phone, null, tint = red, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(filled("Call {number}", "number" to number), color = c.textPrimary, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
            Text("Cove does not call for you", color = c.textMuted, fontSize = 13.sp)
        }
        Icon(CoveStyledIcons.ChevronRight, null, tint = c.textMuted, modifier = Modifier.size(18.dp))
    }
}

/**
 * The hold-to-send button: a ring fills over [SosLogic.HOLD_MS] while the finger stays down; letting go sends nothing.
 * For a screen reader, a custom action starts the countdown (which still has its own Cancel).
 */
@Composable
private fun HoldButton(red: Color, onComplete: () -> Unit) {
    val c = CoveTheme.extendedColors
    var pressedAt by remember { mutableLongStateOf(0L) }
    var progress by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(pressedAt) {
        if (pressedAt == 0L) { progress = 0f; return@LaunchedEffect }
        while (true) {
            val now = System.currentTimeMillis()
            progress = SosLogic.holdProgress(pressedAt, now)
            if (SosLogic.holdComplete(pressedAt, now)) { pressedAt = 0L; onComplete(); break }
            androidx.compose.runtime.withFrameNanos { }
        }
    }
    val label = t("Hold to send SOS")
    Box(
        Modifier.size(200.dp)
            .pointerInput(Unit) { detectTapGestures(onPress = { pressedAt = System.currentTimeMillis(); tryAwaitRelease(); pressedAt = 0L }) }
            .semantics {
                role = Role.Button
                contentDescription = label
                customActions = listOf(CustomAccessibilityAction(t("Start the 5 second countdown")) { onComplete(); true })
            },
        contentAlignment = Alignment.Center
    ) {
        Canvas(Modifier.fillMaxSize()) {
            val stroke = 10.dp.toPx()
            val inset = stroke / 2
            val arcSize = Size(size.width - stroke, size.height - stroke)
            drawArc(c.border, 0f, 360f, false, Offset(inset, inset), arcSize, style = Stroke(stroke))
            if (progress > 0f) drawArc(red, -90f, 360f * progress, false, Offset(inset, inset), arcSize, style = Stroke(stroke, cap = StrokeCap.Round))
        }
        Column(
            Modifier.size(152.dp).clip(CircleShape).background(red), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center
        ) {
            BuoyIcon(SosPalette.onRed(), 34.dp)
            Spacer(Modifier.height(6.dp))
            Text(if (pressedAt != 0L) "Keep holding" else "Hold to send", color = SosPalette.onRed(), fontWeight = FontWeight.Bold, fontSize = 16.sp)
        }
    }
}

/**
 * Wraps the app's screens under the SOS bar. While the bar is on it owns the status bar, so the screen below must not
 * pad for it a second time.
 */
@Composable
internal fun SosBarFrame(content: @Composable () -> Unit) {
    val state by SosManager.active.collectAsState()
    val on = SosLogic.isActive(state, System.currentTimeMillis())
    Column(Modifier.fillMaxSize()) {
        SosActiveBar()
        Box(
            Modifier.weight(1f).fillMaxWidth()
                .then(if (on) Modifier.consumeWindowInsets(WindowInsets.statusBars) else Modifier)
        ) { content() }
    }
}
