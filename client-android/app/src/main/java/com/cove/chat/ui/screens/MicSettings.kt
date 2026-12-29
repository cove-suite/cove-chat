package com.cove.chat.ui.screens

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleStartEffect
import com.cove.chat.CoveApp
import com.cove.chat.audio.MIC_METER_SEGMENTS
import com.cove.chat.audio.MicDevices
import com.cove.chat.audio.MicLogic
import com.cove.chat.rtc.udp.SpeakingTracker
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveListRow
import com.cove.chat.ui.components.FieldLabel
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import dev.cove.kit.icons.CoveStyledIcons
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext

private const val SAMPLE_RATE = 48_000

/**
 * Which microphone calls use, and a level meter to try it. The meter's microphone is closed again when the test
 * stops, the screen goes away or a call starts. [inCall] disables the test: the call holds the microphone.
 */
@Composable
internal fun MicSettings(inCall: Boolean) {
    val c = CoveTheme.extendedColors
    val context = LocalContext.current
    val prefs = CoveApp.instance.preferencesManager
    var selected by remember { mutableStateOf(prefs.preferredMic) }
    var testing by remember { mutableStateOf(false) }
    var lit by remember { mutableIntStateOf(0) }
    var refresh by remember { mutableIntStateOf(0) }
    val options = remember(refresh) { MicDevices.options(context) { t(it) } }
    val shown = selected.takeIf { key -> options.any { it.key == key } }.orEmpty()

    fun granted() = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { if (it) testing = true }

    // A headset may have been plugged in while the app was away; leaving the screen or the app ends the test.
    LifecycleStartEffect(Unit) {
        refresh++
        onStopOrDispose { testing = false }
    }
    LaunchedEffect(inCall) { if (inCall) testing = false }
    LaunchedEffect(testing, selected, inCall) {
        lit = 0
        if (!testing || inCall) return@LaunchedEffect
        val opened = readLevels(MicDevices.preferred(context, selected)) { lit = MicLogic.segments(it) }
        if (!opened) testing = false
        lit = 0
    }

    Column(verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
        FieldLabel("Input Device")
        Column(Modifier.fillMaxWidth().background(c.card, RoundedCornerShape(12.dp))) {
            (listOf("" to t("Default")) + options.map { it.key to it.name }).forEach { (key, name) ->
                CoveListRow(
                    title = name,
                    onClick = { selected = key; prefs.preferredMic = key },
                    selected = shown == key,
                    leading = { Icon(CoveStyledIcons.Mic, null, tint = c.textMuted, modifier = Modifier.size(20.dp)) },
                    trailing = { if (shown == key) Icon(CoveStyledIcons.Check, t("Selected"), tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp)) },
                    contentPadding = PaddingValues(horizontal = Spacing.lg, vertical = Spacing.sm)
                )
            }
        }
        Text("Select which microphone the app should use.", color = c.textMuted, fontSize = CoveType.caption.fontSize)

        Spacer(Modifier.height(Spacing.xs))
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) { FieldLabel("Input Volume") }
            CoveButton(
                if (testing) "Stop Test" else "Test Microphone",
                { if (testing) testing = false else if (granted()) testing = true else ask.launch(Manifest.permission.RECORD_AUDIO) },
                variant = ButtonVariant.Outline, size = ButtonSize.Sm, enabled = !inCall
            )
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            repeat(MIC_METER_SEGMENTS) { i ->
                val color = when {
                    i >= lit -> c.border
                    i > 20 -> MaterialTheme.colorScheme.error
                    i > 16 -> c.warning
                    else -> MaterialTheme.colorScheme.primary
                }
                Box(Modifier.weight(1f).height(10.dp).background(color, RoundedCornerShape(2.dp)))
            }
        }
        Row(Modifier.fillMaxWidth()) {
            Text("Silent", color = c.textMuted, fontSize = CoveType.caption.fontSize, modifier = Modifier.weight(1f))
            Text("Loud", color = c.textMuted, fontSize = CoveType.caption.fontSize)
        }
    }
}

/** Reads the microphone until cancelled and reports each block's level; false when it could not be opened. */
@SuppressLint("MissingPermission") // asked for before the test starts; a refusal is caught below
private suspend fun readLevels(device: android.media.AudioDeviceInfo?, onLevel: (Double) -> Unit): Boolean = withContext(Dispatchers.IO) {
    val block = SAMPLE_RATE / 20
    val record = runCatching {
        val min = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        AudioRecord(
            MediaRecorder.AudioSource.VOICE_COMMUNICATION, SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT, maxOf(min, block * 4)
        )
    }.getOrNull() ?: return@withContext false
    try {
        if (record.state != AudioRecord.STATE_INITIALIZED) return@withContext false
        device?.let { record.setPreferredDevice(it) }
        if (runCatching { record.startRecording() }.isFailure) return@withContext false
        val pcm = ShortArray(block)
        while (isActive) {
            val read = record.read(pcm, 0, block)
            if (read <= 0) return@withContext false
            onLevel(SpeakingTracker.level(pcm, read))
        }
        true
    } finally {
        record.release()
    }
}
