package com.cove.chat.ui.screens

import android.icu.text.ListFormatter
import android.icu.text.NumberFormat
import android.os.Process
import android.os.SystemClock
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.CoveApp
import com.cove.chat.speech.HELPERS_ID
import com.cove.chat.speech.Model
import com.cove.chat.speech.Speech
import com.cove.chat.speech.SpeechManifest
import com.cove.chat.speech.SpeechProblem
import com.cove.chat.speech.SpeechStrings
import com.cove.chat.speech.VoiceItem
import com.cove.chat.speech.VoicePhase
import com.cove.chat.speech.VoiceSource
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveSwitchRow
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.theme.CoveShapes
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.rememberReducedMotion
import dev.cove.kit.icons.CoveStyledIcons
import java.time.Instant
import java.util.Locale

/** A voice message the bubble offers to read; [sentAt] is set for a received one. */
class SpeechSource(val voice: VoiceSource, val sentAt: String? = null)

private fun s(key: String, vararg values: Pair<String, String>) = SpeechStrings.text(AppLanguage.code, key, *values)

private fun locale() = Locale.forLanguageTag(AppLanguage.code)

private fun megabytes(bytes: Long): String = NumberFormat.getInstance(locale()).apply { maximumFractionDigits = 0 }.format(bytes / 1e6)

private fun languageName(code: String): String = Locale.forLanguageTag(SpeechManifest.baseLang(code)).getDisplayLanguage(locale())

/** "Persian and English". */
private fun modelName(model: Model): String =
    ListFormatter.getInstance(locale()).format(SpeechManifest.modelLanguages(model).map(::languageName))

/** Whether this phone can turn speech into text; false until known. */
@Composable
fun rememberSpeechSupported(): Boolean {
    val context = LocalContext.current
    LaunchedEffect(Unit) { Speech.check(context) }
    return Speech.supported == true
}

/** An arrow into a letter (web `IconVoiceText`); the letter does not mirror. */
private val IconVoiceText: ImageVector by lazy {
    ImageVector.Builder("VoiceText", 24.dp, 24.dp, 24f, 24f).apply {
        listOf("M3 12h7M7 8.5l3.5 3.5L7 15.5", "m13 18 4-11 4 11M14.4 14.5h5.2").forEach {
            addPath(
                PathParser().parsePathString(it).toNodes(), stroke = SolidColor(Color.Black), strokeLineWidth = 1.7f,
                strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round
            )
        }
    }.build()
}

/** When this run of the app began: only what was sent since counts as new. */
private fun appStarted(): Instant =
    Instant.ofEpochMilli(System.currentTimeMillis() - (SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime()))

/** The button at the end of the waveform, in the colour of the bubble's text. */
@Composable
fun VoiceTextButton(source: SpeechSource, tint: Color) {
    val speech = Speech.controller
    val key = source.voice.key
    val item = speech.items[key]
    val auto = CoveApp.instance.preferencesManager.voiceTextAuto

    LaunchedEffect(auto, key, source.sentAt) {
        val sent = source.sentAt?.let { runCatching { Instant.parse(it) }.getOrNull() }
        if (auto && sent != null && !sent.isBefore(appStarted()) && speech.items[key] == null) speech.read(source.voice, manual = false)
    }

    val working = item?.phase == VoicePhase.Working
    val open = item?.phase == VoicePhase.Done && item.shown
    val label = s(if (working) "stop" else if (open) "hide" else "show")
    Box(
        Modifier
            .size(width = 36.dp, height = 32.dp)
            .clip(CoveShapes.md)
            .background(tint.copy(alpha = 0.1f))
            .clickable(role = Role.Button) { speech.press(source.voice) }
            .semantics { contentDescription = label }
            .testTag("voice-text-button"),
        contentAlignment = Alignment.Center
    ) {
        when {
            working && !rememberReducedMotion() -> CircularProgressIndicator(color = tint, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
            working -> Icon(CoveStyledIcons.Loader, null, tint = tint, modifier = Modifier.size(18.dp))
            open -> Icon(CoveStyledIcons.ChevronUp, null, tint = tint, modifier = Modifier.size(20.dp))
            else -> Icon(IconVoiceText, null, tint = tint, modifier = Modifier.size(20.dp))
        }
    }
}

private val PROBLEMS = mapOf(
    SpeechProblem.Offline to "offline", SpeechProblem.Stopped to "stopped",
    SpeechProblem.Space to "space", SpeechProblem.Failed to "failed"
)

/** Whether lines stand under the waveform now. */
fun voiceTextOpen(source: SpeechSource): Boolean {
    val item = Speech.controller.items[source.voice.key]?.takeIf { it.shown } ?: return false
    return item.phase != VoicePhase.Working || item.model?.let { Speech.controller.running[it] } != null
}

/**
 * The lines under the waveform: the text, the download, or what went wrong. Their direction follows what they say.
 * [selectable] is for places without a message menu; holding a message opens its menu, which offers "Select text".
 */
@Composable
fun VoiceTextBody(source: SpeechSource, color: Color, linkColor: Color, selectable: Boolean = false) {
    val speech = Speech.controller
    val item = speech.items[source.voice.key]?.takeIf { it.shown }
    val reduced = rememberReducedMotion()
    Box(Modifier.fillMaxWidth().then(if (reduced) Modifier else Modifier.animateContentSize())) {
        if (item != null) VoiceTextLines(source, item, color, linkColor, selectable)
    }
}

@Composable
private fun VoiceTextLines(source: SpeechSource, item: VoiceItem, color: Color, linkColor: Color, selectable: Boolean) {
    val speech = Speech.controller
    val follow = LocalTextStyle.current.copy(textDirection = TextDirection.Content)

    @Composable
    fun note(text: String, action: String? = null) {
        val link = TextLinkStyles(SpanStyle(color = linkColor, fontWeight = FontWeight.SemiBold, textDecoration = TextDecoration.Underline))
        androidx.compose.material3.Text(
            buildAnnotatedString {
                append(text)
                if (action != null) {
                    append(" ")
                    withLink(LinkAnnotation.Clickable("retry", link) { speech.read(source.voice, manual = true) }) { append(action) }
                }
            },
            color = color.copy(alpha = 0.8f), fontSize = 13.sp, lineHeight = 18.sp, style = follow, textAlign = TextAlign.Start,
            modifier = Modifier.fillMaxWidth().padding(top = 6.dp).semantics { liveRegion = LiveRegionMode.Polite }
        )
    }

    when (item.phase) {
        VoicePhase.Working -> {
            val progress = item.model?.let { speech.running[it] } ?: return
            val loaded = "loaded" to megabytes(progress.loaded)
            val total = "total" to megabytes(progress.total)
            val lang = item.lang
            note(if (lang != null && item.model != HELPERS_ID) s("downloading", "language" to languageName(lang), loaded, total) else s("downloading_first", loaded, total))
        }
        VoicePhase.Error -> {
            val model = if (item.problem == SpeechProblem.Other) item.model?.let(SpeechManifest::model) else null
            if (model != null && item.lang != null) {
                note(s("sounds_like", "language" to languageName(item.lang)), s("download_it", "size" to megabytes(model.data.size)))
            } else {
                note(s(PROBLEMS[item.problem] ?: "failed"), s("retry"))
            }
        }
        VoicePhase.Done -> if (item.text.isNullOrEmpty()) note(s("no_speech")) else {
            val words: @Composable () -> Unit = {
                androidx.compose.material3.Text(
                    item.text, color = color, fontSize = 15.sp, lineHeight = 22.sp, style = follow, textAlign = TextAlign.Start,
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("voice-text")
                )
            }
            if (selectable) SelectionContainer { words() } else words()
        }
    }
}

private val COMMON = listOf("en-fa", "tr-az", "ar", "en-ru-uk", "en-es-it-pt")
private const val SHOWN = 4

/** The models listed before "More languages": the likely ones, those of the app language first. */
private fun firstModels(appLang: String): List<Model> {
    val code = SpeechManifest.MODELS.flatMap { it.langs }.firstOrNull { SpeechManifest.baseLang(it) == appLang } ?: "en"
    val mine = SpeechManifest.modelFor(code, emptySet())
    return (listOfNotNull(mine?.id) + COMMON).distinct().take(SHOWN).mapNotNull(SpeechManifest::model)
}

/** Settings > Voice & Video: voice messages as text. */
@Composable
fun VoiceTextSettings() {
    if (!rememberSpeechSupported()) return
    val c = CoveTheme.extendedColors
    val prefs = CoveApp.instance.preferencesManager
    val speech = Speech.controller
    var auto by remember { mutableStateOf(prefs.voiceTextAuto) }
    var find by remember { mutableStateOf(prefs.voiceTextFind) }
    var all by remember { mutableStateOf(false) }
    // The order is fixed while the page is open, so that a row does not move when pressed.
    val first = remember { firstModels(AppLanguage.code) }
    LaunchedEffect(Unit) { speech.refreshStored() }
    val busy = SpeechManifest.MODELS.filter { it.id in speech.stored || it.id in speech.running }
    val listed = if (all) SpeechManifest.MODELS else first + busy.filter { it !in first }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        com.cove.chat.ui.components.FieldLabel(s("settings.title"))
        Text(s("settings.private"), color = c.textMuted, fontSize = CoveType.caption.fontSize)
        CoveSwitchRow(s("settings.auto"), auto, caption = s("settings.auto_hint")) { auto = it; prefs.voiceTextAuto = it }
        CoveSwitchRow(s("settings.find"), find, caption = s("settings.find_hint")) { find = it; prefs.voiceTextFind = it }
        Box(Modifier.padding(top = 8.dp)) { com.cove.chat.ui.components.FieldLabel(s("settings.languages")) }
        listed.forEach { model -> LanguageRow(model) }
        if (!all) CoveButton(s("settings.more"), { all = true }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, contentColor = c.link)
    }
}

@Composable
private fun LanguageRow(model: Model) {
    val c = CoveTheme.extendedColors
    val speech = Speech.controller
    val progress = speech.running[model.id]
    val here = model.id in speech.stored
    val problem = speech.failed[model.id]
    val size = "size" to megabytes(model.data.size)
    val name = modelName(model)
    val description = when {
        progress != null -> s("settings.downloading")
        here -> s("settings.on_device", size)
        problem != null -> "${s(PROBLEMS[problem] ?: "failed")} ${s("settings.size", size)}"
        else -> s("settings.size", size)
    }
    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f)) {
            Text(name, color = c.textPrimary, style = CoveType.body, fontWeight = FontWeight.Medium)
            Text(description, color = c.textMuted, style = CoveType.label, fontWeight = FontWeight.Normal)
            if (progress != null) {
                val part = (progress.loaded.toFloat() / progress.total).coerceIn(0f, 1f)
                Row(Modifier.padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(
                        Modifier.width(96.dp).height(6.dp).clip(CoveShapes.md).background(c.border)
                            .semantics { contentDescription = name; progressBarRangeInfo = androidx.compose.ui.semantics.ProgressBarRangeInfo(part, 0f..1f) }
                    ) { Box(Modifier.fillMaxWidth(part).fillMaxHeight().background(MaterialTheme.colorScheme.primary)) }
                    Text(s("settings.progress", "loaded" to megabytes(progress.loaded), "total" to megabytes(model.data.size)), color = c.textMuted, fontSize = CoveType.caption.fontSize)
                }
            }
        }
        CoveButton(
            s(if (progress != null) "settings.stop" else if (here) "settings.remove" else "settings.download"),
            { if (progress != null) speech.stopDownload(model.id) else if (here) speech.remove(model) else speech.download(model) },
            variant = ButtonVariant.Outline, size = ButtonSize.Sm
        )
    }
}

/** Data & Storage: the downloaded languages, a kind of their own (they are not cache and stay on sign-out). */
@Composable
fun VoiceTextStorageCard() {
    val context = LocalContext.current
    var used by remember { mutableStateOf(0L) }
    // Read from disk each time the set changes; nothing of the engine is started by looking.
    val speech = Speech.controller
    LaunchedEffect(speech.stored, speech.running.size) {
        speech.refreshStored()
        used = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            com.cove.chat.speech.ModelStore(Speech.modelsRoot(context)).usedBytes()
        }
    }
    if (used == 0L) return
    val c = CoveTheme.extendedColors
    Row(Modifier.fillMaxWidth().clip(CoveShapes.md).border(1.dp, c.border, CoveShapes.md).padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(s("settings.title"), color = c.textPrimary, fontSize = CoveType.body.fontSize, fontWeight = FontWeight.Medium)
            Text("${s("settings.languages")}: ${s("settings.on_device", "size" to megabytes(used))}", color = c.textMuted, fontSize = CoveType.label.fontSize)
        }
        CoveButton(s("settings.remove"), { speech.removeAllModels(); used = 0 }, variant = ButtonVariant.Outline, size = ButtonSize.Sm)
    }
}
