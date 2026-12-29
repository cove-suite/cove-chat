package com.cove.chat.ui.screens

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.cove.chat.themes.ChatBackground
import com.cove.chat.themes.ChatPatternIds
import com.cove.chat.themes.CoveThemeParser
import com.cove.chat.themes.ImageFit
import com.cove.chat.themes.ImagePosition
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import com.cove.chat.themes.InstallResult
import com.cove.chat.themes.ThemeAsset
import com.cove.chat.themes.ThemeColor
import com.cove.chat.themes.ThemeDraft
import com.cove.chat.themes.ThemeMode
import com.cove.chat.themes.ThemeState
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveChip
import com.cove.chat.ui.components.CoveIconButton
import com.cove.chat.ui.components.CoveSegmented
import com.cove.chat.ui.components.CoveSwitchRow
import com.cove.chat.ui.components.CoveTextField
import com.cove.chat.ui.components.FieldLabel
import com.cove.chat.ui.components.I18nToast
import com.cove.chat.ui.components.Segment
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.chatBackgroundLabel
import com.cove.chat.ui.components.chatBackgroundPattern
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveShapes
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import com.cove.chat.ui.theme.ThemeSettings
import dev.cove.kit.icons.CoveStyledIcons
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** A mid colour that reads under both light and dark text. */
private const val DEFAULT_COLOR = "220 10% 50%"

private fun color(triplet: String) = Color(ThemeColor.tripletToArgb(triplet))

/**
 * Create or edit a theme (web `ThemeEditor`): the allow-listed colours against a live sample, contrast fixes, a chat
 * background, and the same `.covetheme` file the web writes. Nothing is applied until Save, or Apply after a preview.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ThemeEditorDialog(start: ThemeDraft, isNew: Boolean, onClose: () -> Unit) {
    val c = CoveTheme.extendedColors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var draft by remember { mutableStateOf(start) }
    // Opens on the variant that is on screen.
    var lightVariant by remember { mutableStateOf(!ThemeSettings.dark) }
    var open by remember { mutableStateOf<String?>(null) }
    var share by remember { mutableStateOf<Pair<String, ByteArray>?>(null) }
    val light = lightVariant && draft.light != null
    val tokens = draft.tokensOf(light)
    val errors = remember(draft) { draft.errors() }
    val ok = errors.isEmpty()

    fun say(text: String) = I18nToast.make(context, text, Toast.LENGTH_SHORT).show()

    fun save() {
        val updated = ThemeState.installed.any { it.definition.id == draft.id }
        when (val r = ThemeState.install(draft.build())) {
            is InstallResult.Installed -> {
                say(t(if (updated) "Updated “{name}”" else "Installed “{name}”").replace("{name}", draft.name.en.trim()))
                onClose()
            }
            is InstallResult.Refused -> say(themeIssueMessage(r.error))
        }
    }

    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        // The dialog has a window of its own, whose clock and battery icons would stay white on a light page.
        val view = LocalView.current
        SideEffect {
            (view.parent as? DialogWindowProvider)?.window?.let { WindowCompat.getInsetsController(it, view).isAppearanceLightStatusBars = !ThemeSettings.dark }
        }
        Column(Modifier.fillMaxSize().background(c.popover).systemBarsPadding().imePadding()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = Spacing.lg, vertical = Spacing.sm), verticalAlignment = Alignment.CenterVertically) {
                Text(if (isNew) "Create theme" else "Edit theme", color = c.textPrimary, style = CoveType.body, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                CoveIconButton(CoveStyledIcons.Close, "Close", onClose)
            }
            ThemeSample(tokens, draft, Modifier.padding(horizontal = Spacing.lg))

            Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(Spacing.lg), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                Text("Changes show in the sample first. Use Preview to try them across the app.", color = c.textMuted, fontSize = CoveType.caption.fontSize)
                if (!ok) {
                    Column(Modifier.fillMaxWidth().border(1.dp, MaterialTheme.colorScheme.error, CoveShapes.md).padding(Spacing.md)) {
                        Text("This theme cannot be saved yet", color = MaterialTheme.colorScheme.error, style = CoveType.label, fontWeight = FontWeight.SemiBold)
                        errors.take(6).forEach { Text(themeIssueMessage(it), color = c.textPrimary, fontSize = CoveType.caption.fontSize) }
                    }
                }

                Heading("Details")
                Field("Name", draft.name.en) { draft = draft.copy(name = draft.name.copy(en = it.take(40))) }
                Field("Name in Persian", draft.name.fa.orEmpty()) { draft = draft.copy(name = draft.name.copy(fa = it.take(40))) }
                Field("Name in Arabic", draft.name.ar.orEmpty()) { draft = draft.copy(name = draft.name.copy(ar = it.take(40))) }
                Field("Name in Russian", draft.name.ru.orEmpty()) { draft = draft.copy(name = draft.name.copy(ru = it.take(40))) }
                Field("Name in Turkish", draft.name.tr.orEmpty()) { draft = draft.copy(name = draft.name.copy(tr = it.take(40))) }
                Field("Author", draft.author) { draft = draft.copy(author = it.take(60)) }
                Field("License", draft.license) { draft = draft.copy(license = it.take(40)) }
                Text("For example CC0-1.0 or MIT.", color = c.textMuted, fontSize = CoveType.caption.fontSize)

                Heading("Colours")
                if (draft.base == ThemeMode.Dark) {
                    if (draft.light != null) {
                        CoveSegmented(listOf(Segment("Dark"), Segment("Light")), if (light) 1 else 0, { lightVariant = it == 1 })
                        CoveButton("Remove light variant", { draft = draft.removeLightVariant(); lightVariant = false }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
                    } else {
                        CoveButton("Add a light variant", { draft = draft.addLightVariant(); lightVariant = true }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
                    }
                }
                val issues = ThemeDraft.contrastIssues(tokens)
                if (issues.isNotEmpty()) {
                    Column(Modifier.fillMaxWidth().background(c.card, CoveShapes.md).padding(Spacing.md), verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(CoveStyledIcons.Warning, null, tint = c.warning, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(Spacing.sm))
                            Text(t("Low contrast: {count}").replace("{count}", issues.size.toString()), color = c.textPrimary, style = CoveType.label, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            CoveButton("Fix all", { draft = draft.replaceTokens(light, ThemeDraft.autoFix(tokens)) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
                        }
                        issues.forEach { issue ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                val pair = t("{text} on {surface}: {ratio}:1")
                                    .replace("{text}", t(ThemeDraft.LABELS.getValue(issue.foreground)))
                                    .replace("{surface}", t(ThemeDraft.LABELS.getValue(issue.surface)))
                                    .replace("{ratio}", "%.1f".format(issue.ratio))
                                Text(
                                    if (issue.blocking) "$pair · ${t("Blocks saving")}" else pair,
                                    color = if (issue.blocking) MaterialTheme.colorScheme.error else c.textPrimary,
                                    fontSize = CoveType.caption.fontSize, modifier = Modifier.weight(1f)
                                )
                                CoveButton("Fix", { draft = draft.setToken(light, issue.foreground, issue.fix) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
                            }
                        }
                    }
                }
                ThemeDraft.GROUPS.forEach { group ->
                    Text(group.title, color = c.textMuted, fontSize = CoveType.caption.fontSize, fontWeight = FontWeight.Bold)
                    group.tokens.forEach { name ->
                        ColourPicker(
                            ThemeDraft.LABELS.getValue(name), tokens.getValue(name), open == name,
                            { open = if (open == name) null else name }
                        ) { draft = draft.setToken(light, name, it) }
                    }
                }

                Heading("Chat background")
                BackgroundEditor(draft, open, { open = it }) { draft = it }
            }

            FlowRow(
                Modifier.fillMaxWidth().padding(horizontal = Spacing.lg, vertical = Spacing.sm),
                horizontalArrangement = Arrangement.spacedBy(Spacing.sm, Alignment.End), verticalArrangement = Arrangement.spacedBy(Spacing.xs)
            ) {
                CoveButton("Preview in app", {
                    ThemeState.startPreview(draft.toTheme(), draft.assets(), install = true)
                    onClose()
                }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = ok)
                CoveButton("Export file", { shareThemeFile(context, draft.fileName, draft.build()) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = ok)
                CoveButton("Share to chat", { share = draft.fileName to draft.build() }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = ok)
                CoveButton("Cancel", onClose, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
                CoveButton("Save theme", ::save, size = ButtonSize.Sm, enabled = ok)
            }
        }
    }

    share?.let { (name, bytes) ->
        ForwardDialog("", onDismiss = { share = null }, onPick = { target ->
            share = null
            scope.launch {
                val sent = runCatching { sendPrepared(target, bytes, CoveThemeParser.MIME, name, "file", asDocument = true) }.isSuccess
                say(if (sent) "Theme file sent." else "Couldn't send the theme file.")
            }
        }, title = "Share theme")
    }
}

@Composable
private fun Heading(text: String) {
    Text(text, color = CoveTheme.extendedColors.textPrimary, style = CoveType.body, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = Spacing.md))
}

@Composable
private fun Field(label: String, value: String, onChange: (String) -> Unit) {
    Column {
        FieldLabel(label)
        CoveTextField(value, onChange, Modifier.fillMaxWidth())
    }
}

/** A colour row that opens into a hex field and hue, saturation and lightness sliders. */
@Composable
private fun ColourPicker(label: String, value: String, expanded: Boolean, onToggle: () -> Unit, onChange: (String) -> Unit) {
    val c = CoveTheme.extendedColors
    val hex = ThemeColor.tripletToHex(value)
    Column(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().clip(CoveShapes.md).clickable(onClick = onToggle).padding(vertical = Spacing.sm), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(28.dp).clip(CircleShape).background(color(value)).border(1.dp, c.border, CircleShape))
            Spacer(Modifier.width(Spacing.md))
            Text(label, color = c.textPrimary, style = CoveType.label, modifier = Modifier.weight(1f))
            Icon(if (expanded) CoveStyledIcons.ChevronUp else CoveStyledIcons.ChevronDown, null, tint = c.textMuted, modifier = Modifier.size(18.dp))
        }
        if (expanded) {
            var typed by remember(hex) { mutableStateOf(hex) }
            FieldLabel("Hex colour")
            CoveTextField(typed, { typed = it; if (it.length == 7 && it.startsWith("#")) onChange(it) }, Modifier.fillMaxWidth())
            val hsl = ThemeColor.tripletToHsl(value)
            listOf(360f, 100f, 100f).forEachIndexed { i, max ->
                val name = t(listOf("Hue", "Saturation", "Lightness")[i])
                Text(name, color = c.textMuted, fontSize = CoveType.caption.fontSize)
                Slider(
                    hsl[i].toFloat(),
                    { next ->
                        val parts = hsl.copyOf().apply { this[i] = next.roundToInt().toDouble() }
                        onChange(ThemeColor.hslTriplet(parts[0], parts[1], parts[2]))
                    },
                    valueRange = 0f..max, modifier = Modifier.semantics { contentDescription = "$label $name" }
                )
            }
        }
    }
}

@Composable
private fun Range(label: String, value: Float, max: Float, shown: String, onChange: (Float) -> Unit) {
    val c = CoveTheme.extendedColors
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = c.textMuted, fontSize = CoveType.caption.fontSize, modifier = Modifier.width(72.dp))
        val name = t(label)
        Slider(value, onChange, valueRange = 0f..max, modifier = Modifier.weight(1f).semantics { contentDescription = name })
        Text(shown, color = c.textMuted, fontSize = CoveType.caption.fontSize, modifier = Modifier.padding(start = Spacing.sm))
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BackgroundEditor(draft: ThemeDraft, open: String?, onOpen: (String?) -> Unit, onChange: (ThemeDraft) -> Unit) {
    val c = CoveTheme.extendedColors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var crop by remember { mutableStateOf<android.net.Uri?>(null) }
    val bg = draft.background
    fun set(next: ChatBackground) = onChange(draft.copy(background = next))
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { if (it != null) crop = it }
    fun choose() = picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))

    FlowRow(horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
        CoveChip("None", bg == ChatBackground.None, { set(ChatBackground.None) })
        CoveChip("Pattern", bg is ChatBackground.Pattern, { if (bg !is ChatBackground.Pattern) set(ChatBackground.Pattern(ChatPatternIds.first())) })
        CoveChip("Colour", bg is ChatBackground.Color, { if (bg !is ChatBackground.Color) set(ChatBackground.Color(DEFAULT_COLOR)) })
        CoveChip("Gradient", bg is ChatBackground.Gradient, { if (bg !is ChatBackground.Gradient) set(ChatBackground.Gradient("220 10% 44%", "220 10% 56%", 160)) })
        CoveChip("Image", bg is ChatBackground.Image, { if (bg !is ChatBackground.Image) draft.image?.let { onChange(draft.setImage(it)) } ?: choose() })
    }

    when (bg) {
        ChatBackground.None -> Unit
        is ChatBackground.Pattern -> FlowRow(horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
            ChatPatternIds.forEach { id -> CoveChip(chatBackgroundLabel(id), bg.pattern == id, { set(ChatBackground.Pattern(id)) }) }
        }
        is ChatBackground.Color -> ColourPicker("Colour", bg.color, open == "bg", { onOpen(if (open == "bg") null else "bg") }) {
            ThemeColor.parse(it)?.let { p -> set(ChatBackground.Color(p.value)) }
        }
        is ChatBackground.Gradient -> {
            val stops = bg.stops
            fun withStops(next: List<String>) = set(bg.copy(from = next.first(), to = next.last(), mid = next.subList(1, next.size - 1).toList()))
            stops.forEachIndexed { i, stop ->
                Row(verticalAlignment = Alignment.Top) {
                    Box(Modifier.weight(1f)) {
                        val label = when (i) {
                            0 -> t("Start colour")
                            stops.lastIndex -> t("End colour")
                            else -> t("Colour {n}").replace("{n}", (i + 1).toString())
                        }
                        ColourPicker(label, stop, open == "bg$i", { onOpen(if (open == "bg$i") null else "bg$i") }) { value ->
                            ThemeColor.parse(value)?.let { p -> withStops(stops.toMutableList().apply { this[i] = p.value }) }
                        }
                    }
                    if (stops.size > 2) CoveIconButton(CoveStyledIcons.Close, "Remove colour", { onOpen(null); withStops(stops.filterIndexed { j, _ -> j != i }) })
                }
            }
            if (stops.size < 4) {
                // The new stop starts as a copy of the one before the end.
                CoveButton("Add colour", { withStops(stops.dropLast(1) + stops[stops.size - 2] + stops.last()) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
            }
            Range("Angle", bg.angle.toFloat(), 360f, "${bg.angle}°") { set(bg.copy(angle = (it / 5).roundToInt() * 5)) }
        }
        is ChatBackground.Image -> {
            draft.image?.let { Text("${it.width}×${it.height} · ${it.bytes.size / 1024} KB", color = c.textMuted, fontSize = CoveType.caption.fontSize) }
            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                CoveButton(if (draft.image == null) "Choose image" else "Replace image", ::choose, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
                if (draft.image != null) CoveButton("Remove image", { onChange(draft.setImage(null)) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                CoveChip("Fill", bg.fit == ImageFit.Cover, { set(bg.copy(fit = ImageFit.Cover)) })
                CoveChip("Fit", bg.fit == ImageFit.Contain, { set(bg.copy(fit = ImageFit.Contain)) })
                CoveChip("Tile", bg.fit == ImageFit.Tile, { set(bg.copy(fit = ImageFit.Tile)) })
            }
            if (bg.fit != ImageFit.Tile) {
                FieldLabel("Position")
                val current = bg.position ?: ImagePosition(50, 50)
                listOf(0 to "Top", 50 to "Middle", 100 to "Bottom").forEach { (y, v) ->
                    Row(horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                        listOf(0 to "left", 50 to "centre", 100 to "right").forEach { (x, h) ->
                            val on = current.x == x && current.y == y
                            val name = "${t(v)} ${t(h)}"
                            Box(
                                Modifier.size(32.dp).clip(CoveShapes.md).background(if (on) MaterialTheme.colorScheme.primary else c.card)
                                    .border(1.dp, c.border, CoveShapes.md).semantics { contentDescription = name }
                                    .clickable { set(bg.copy(position = ImagePosition(x, y))) }
                            )
                        }
                    }
                }
            }
            Range("Blur", bg.blur, 20f, "${bg.blur.roundToInt()}px") { set(bg.copy(blur = it.roundToInt().toFloat())) }
            Range("Dim", bg.dim * 100, 80f, "${(bg.dim * 100).roundToInt()}%") { set(bg.copy(dim = (it / 5).roundToInt() * 5 / 100f)) }
            CoveSwitchRow("Keep the doodle pattern on top", bg.pattern) { set(bg.copy(pattern = it)) }
            Text("PNG, JPEG or WebP, up to 2 MB. Images are cropped and compressed on this device.", color = c.textMuted, fontSize = CoveType.caption.fontSize)
        }
    }

    crop?.let { uri ->
        PhotoEditorDialog(uri, square = false, onCancel = { crop = null }) { bitmap ->
            crop = null
            scope.launch {
                // Null means the picture was not edited: use it as picked.
                val asset = withContext(Dispatchers.Default) {
                    (bitmap ?: runCatching { context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) } }.getOrNull())
                        ?.let(::themeImage)
                }
                if (asset != null) onChange(draft.setImage(asset))
                else I18nToast.make(context, "Couldn't open this image.", Toast.LENGTH_SHORT).show()
            }
        }
    }
}

/** Re-encodes a picture until it fits the theme format's image limit, at the web's sizes and qualities. */
private fun themeImage(source: Bitmap): ThemeAsset? {
    for ((side, quality) in listOf(2048 to 82, 1600 to 72, 1200 to 60, 900 to 50)) {
        val scale = minOf(1f, side.toFloat() / maxOf(source.width, source.height))
        val scaled = Bitmap.createScaledBitmap(source, maxOf(1, (source.width * scale).roundToInt()), maxOf(1, (source.height * scale).roundToInt()), true)
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, quality, out)
        if (out.size() <= CoveThemeParser.MAX_IMAGE_BYTES) return ThemeAsset("image/jpeg", out.toByteArray(), scaled.width, scaled.height)
    }
    return null
}

/** A small chat in the draft's own colours. */
@Composable
private fun ThemeSample(tokens: Map<String, String>, draft: ThemeDraft, modifier: Modifier) {
    fun tok(name: String) = color(tokens.getValue(name))
    val bg = draft.background
    val picture = remember(draft.image) { draft.image?.let { BitmapFactory.decodeByteArray(it.bytes, 0, it.bytes.size)?.asImageBitmap() } }
    Box(modifier.fillMaxWidth().height(148.dp).clip(CoveShapes.lg).border(1.dp, tok("border"), CoveShapes.lg).background(tok("background"))) {
        when (bg) {
            ChatBackground.None -> Unit
            is ChatBackground.Pattern -> Box(Modifier.matchParentSize().chatBackgroundPattern(bg.pattern, alpha = 0.12f, wallpaper = false))
            is ChatBackground.Color -> Box(Modifier.matchParentSize().background(color(bg.color)))
            is ChatBackground.Gradient -> Box(Modifier.matchParentSize().background(Brush.verticalGradient(bg.stops.map(::color))))
            is ChatBackground.Image -> picture?.let {
                Image(
                    it, null, Modifier.matchParentSize().blur(bg.blur.dp),
                    contentScale = if (bg.fit == ImageFit.Contain) ContentScale.Fit else ContentScale.Crop,
                    alignment = androidx.compose.ui.BiasAlignment((bg.position?.x ?: 50) / 50f - 1f, (bg.position?.y ?: 50) / 50f - 1f)
                )
                Box(Modifier.matchParentSize().background(Color.Black.copy(alpha = bg.dim)))
            }
        }
        Column(Modifier.fillMaxSize().padding(Spacing.md), verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
            Text("Hello! How is it going?", color = tok("message-incoming-foreground"), fontSize = CoveType.label.fontSize, modifier = Modifier.clip(CoveShapes.lg).background(tok("message-incoming")).padding(horizontal = 10.dp, vertical = 6.dp))
            Text("Great, thanks!", color = tok("message-own-foreground"), fontSize = CoveType.label.fontSize, modifier = Modifier.align(Alignment.End).clip(CoveShapes.lg).background(tok("message-own")).padding(horizontal = 10.dp, vertical = 6.dp))
            Spacer(Modifier.weight(1f))
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("Write a message…", color = tok("muted-foreground"), fontSize = CoveType.label.fontSize, modifier = Modifier.weight(1f).clip(CoveShapes.md).background(tok("card")).padding(horizontal = 10.dp, vertical = 8.dp))
                Spacer(Modifier.width(Spacing.sm))
                Box(Modifier.size(34.dp).clip(CircleShape).background(tok("primary")), contentAlignment = Alignment.Center) {
                    Icon(CoveStyledIcons.Send, null, tint = tok("primary-foreground"), modifier = Modifier.size(18.dp))
                }
            }
        }
    }
}
