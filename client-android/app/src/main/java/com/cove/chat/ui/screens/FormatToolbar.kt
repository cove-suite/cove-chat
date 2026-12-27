package com.cove.chat.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalTextToolbar
import androidx.compose.ui.platform.TextToolbar
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.ui.components.CoveIconButton
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.Radius
import dev.cove.kit.icons.CoveStyledIcons
import com.cove.chat.ui.theme.CoveTextStyle

/** The hardware keyboard's shortcut with Ctrl or Cmd held, or null. */
internal fun formatShortcut(key: Key, shift: Boolean): Format? = when {
    shift && key == Key.X -> Format.Strike
    shift && key == Key.P -> Format.Hidden
    shift -> null
    key == Key.B -> Format.Bold
    key == Key.I -> Format.Italic
    key == Key.U -> Format.Underline
    key == Key.E -> Format.Code
    key == Key.K -> Format.Link
    else -> null
}

private val Format.label: String
    get() = when (this) {
        Format.Bold -> "Bold"
        Format.Italic -> "Italic"
        Format.Underline -> "Underline"
        Format.Strike -> "Strikethrough"
        Format.Hidden -> "Hidden text"
        Format.Code -> "Code"
        Format.Link -> "Link"
        Format.Quote -> "Quote"
    }

private val BAR_HEIGHT = 48.dp
private val BAR_GAP = 4.dp

/** Where the box under the formatting bar begins, for [KeepFormatBarFree]. */
internal class BoxTop { var px = Float.MAX_VALUE }

internal fun Modifier.boxTop(top: BoxTop): Modifier = onGloballyPositioned { top.px = it.positionInRoot().y }

/** The area Android keeps its Cut and Copy bubble off: the selection, and with a selection also the bar above the box. */
internal fun bubbleArea(selection: Rect, boxTop: Float, bar: Float, selected: Boolean): Rect =
    if (selected) selection.copy(top = minOf(selection.top, boxTop - bar)) else selection

/** Android's Cut and Copy bubble opens right above a selection, where the formatting bar is: it would take its taps. */
@Composable
internal fun KeepFormatBarFree(top: BoxTop, content: @Composable () -> Unit) {
    val android = LocalTextToolbar.current
    val bar = with(LocalDensity.current) { (BAR_HEIGHT + BAR_GAP).toPx() }
    val raised = remember(android, bar) {
        object : TextToolbar by android {
            override fun showMenu(rect: Rect, onCopyRequested: (() -> Unit)?, onPasteRequested: (() -> Unit)?, onCutRequested: (() -> Unit)?, onSelectAllRequested: (() -> Unit)?) =
                android.showMenu(bubbleArea(rect, top.px, bar, onCopyRequested != null), onCopyRequested, onPasteRequested, onCutRequested, onSelectAllRequested)

            override fun showMenu(
                rect: Rect, onCopyRequested: (() -> Unit)?, onPasteRequested: (() -> Unit)?, onCutRequested: (() -> Unit)?, onSelectAllRequested: (() -> Unit)?,
                onAutofillRequested: (() -> Unit)?
            ) = android.showMenu(
                bubbleArea(rect, top.px, bar, onCopyRequested != null), onCopyRequested, onPasteRequested, onCutRequested, onSelectAllRequested, onAutofillRequested
            )
        }
    }
    CompositionLocalProvider(LocalTextToolbar provides raised, content = content)
}

/**
 * The row of formatting buttons shown while text is selected; they share the width. The buttons take no focus, so the keyboard and the selection stay. While a link is added, its address field takes the row's place.
 */
@Composable
internal fun FormatToolbar(
    marked: Marked,
    palette: ComposerPalette,
    link: String?,
    onFormat: (Format) -> Unit,
    onLinkChange: (String) -> Unit,
    onLinkDone: (String) -> Unit,
    onLinkCancel: () -> Unit
) {
    val shape = RoundedCornerShape(Radius.md)
    val frame = Modifier.fillMaxWidth().padding(bottom = BAR_GAP).clip(shape).background(palette.card).border(1.dp, palette.border, shape)
    if (link != null) {
        val focus = remember { FocusRequester() }
        LaunchedEffect(Unit) { focus.requestFocus() }
        val allowed = linkAddress(link) != null
        Row(frame, verticalAlignment = Alignment.CenterVertically) {
            CoveIconButton(CoveStyledIcons.Close, "Cancel", onLinkCancel, size = 48.dp, tint = palette.muted)
            val label = t("Link address")
            BasicTextField(
                value = link, onValueChange = onLinkChange, singleLine = true,
                textStyle = CoveTextStyle.copy(color = palette.text, fontSize = 15.sp, textDirection = TextDirection.Ltr),
                cursorBrush = SolidColor(palette.accent),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Done, autoCorrectEnabled = false),
                keyboardActions = KeyboardActions(onDone = { if (allowed) onLinkDone(link) }),
                modifier = Modifier.weight(1f).focusRequester(focus).semantics { contentDescription = label }
            )
            CoveIconButton(CoveStyledIcons.Check, "Add link", { onLinkDone(link) }, size = 48.dp, tint = palette.accent, enabled = allowed)
        }
        return
    }
    Row(frame, verticalAlignment = Alignment.CenterVertically) {
        for (f in Format.entries) {
            if (f == Format.Hidden) Box(Modifier.padding(horizontal = 4.dp).width(1.dp).height(24.dp).background(palette.border))
            FormatButton(f, isOn(marked, f), palette, Modifier.weight(1f, fill = false)) { onFormat(f) }
        }
    }
}

@Composable
private fun FormatButton(f: Format, on: Boolean, palette: ComposerPalette, modifier: Modifier, onClick: () -> Unit) {
    val tint: Color = if (on) palette.accent else palette.muted
    val label = t(f.label)
    Box(
        modifier.widthIn(max = 48.dp).fillMaxWidth().height(BAR_HEIGHT).clip(RoundedCornerShape(Radius.md))
            .background(if (on) palette.accent.copy(alpha = 0.16f) else Color.Transparent)
            .toggleable(value = on, role = Role.Checkbox) { onClick() }
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center
    ) {
        val icon = when (f) {
            Format.Bold -> CoveStyledIcons.Bold
            Format.Italic -> CoveStyledIcons.Italic
            Format.Underline -> CoveStyledIcons.Underline
            Format.Strike -> CoveStyledIcons.Strikethrough
            Format.Hidden -> CoveStyledIcons.EyeOff
            Format.Link -> CoveStyledIcons.Link
            Format.Quote -> CoveStyledIcons.Quote
            Format.Code -> null
        }
        if (icon != null) Icon(icon, null, tint = tint, modifier = Modifier.size(20.dp))
        // The icon set has no code glyph.
        else androidx.compose.material3.Text("<>", color = tint, fontSize = 15.sp, fontFamily = FontFamily.Monospace)
    }
}
