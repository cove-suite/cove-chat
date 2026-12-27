package com.cove.chat.ui.components

import androidx.compose.runtime.SideEffect
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.window.DialogWindowProvider
import com.cove.chat.R
import androidx.compose.foundation.background
import dev.cove.kit.icons.CoveStyledIcons
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.runtime.remember
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.SecureFlagPolicy
import com.cove.chat.ui.theme.CoveShapes
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing

/** Same sizes as the web `ModalShell`; [Media] is edge-to-edge black for photo / video viewers. */
enum class DialogSize(val maxWidth: Dp) { Sm(360.dp), Md(480.dp), Lg(640.dp), Media(Dp.Unspecified) }

/**
 * The one dialog scaffold: flat bordered panel with an optional title row (and close button), a body and an optional
 * footer row of actions. [container] / [border] / [titleColor] / [footerContainer] only exist for Whisper mode's own palette.
 *
 * @param alignTop anchors the panel near the top (search-style dialogs) instead of centring it.
 * @param footer actions laid out end-aligned on the card tone; pass [CoveButton]s.
 */
@Composable
fun CoveDialog(
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    title: String? = null,
    size: DialogSize = DialogSize.Md,
    alignTop: Boolean = false,
    showClose: Boolean = true,
    container: Color = Color.Unspecified,
    border: Color = Color.Unspecified,
    titleColor: Color = Color.Unspecified,
    /** Space before the title text (24dp where the content below uses 24dp edge alignment). */
    titleStart: Dp = Spacing.lg,
    footerContainer: Color = Color.Unspecified,
    /** Keeps the dialog out of screenshots and the recent-apps view (keys and recovery codes). */
    secure: Boolean = false,
    footer: (@Composable RowScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit
) {
    val c = CoveTheme.extendedColors
    val props = DialogProperties(
        usePlatformDefaultWidth = false,
        securePolicy = if (secure) SecureFlagPolicy.SecureOn else SecureFlagPolicy.Inherit
    )
    if (size == DialogSize.Media) {
        // The black reaches under the system bars; what is on it stays clear of them.
        val edge = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false, securePolicy = props.securePolicy)
        Dialog(onDismissRequest = onDismiss, properties = edge) {
            DialogMotion()
            Box(modifier.fillMaxSize().background(c.mediaBackground).systemBarsPadding()) {
                Column(Modifier.fillMaxSize(), content = content)
                if (title != null) Text(
                    title, style = CoveType.title, color = Color.White,
                    modifier = Modifier.align(Alignment.TopCenter).padding(Spacing.lg).clip(CoveShapes.md)
                        .background(Color.Black.copy(alpha = 0.45f)).padding(horizontal = Spacing.sm, vertical = Spacing.xs)
                )
                if (showClose) {
                    CoveIconButton(
                        CoveStyledIcons.Close, "Close", onDismiss,
                        Modifier.align(Alignment.TopEnd).padding(Spacing.lg),
                        variant = IconButtonVariant.Scrim, size = 32.dp, iconSize = 16.dp
                    )
                }
            }
        }
        return
    }
    val bg = if (container != Color.Unspecified) container else c.chatCanvas
    val line = if (border != Color.Unspecified) border else c.border
    val panel: @Composable () -> Unit = {
        Column(
            modifier
                .padding(horizontal = Spacing.lg)
                .widthIn(max = size.maxWidth)
                .fillMaxWidth()
                .clip(CoveShapes.md)
                .background(bg)
                .border(1.dp, line, CoveShapes.md)
        ) {
            if (title != null) {
                Row(
                    Modifier.fillMaxWidth().padding(start = titleStart, top = Spacing.xs, bottom = Spacing.xs, end = Spacing.sm),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        title, style = CoveType.title,
                        color = if (titleColor != Color.Unspecified) titleColor else c.textPrimary,
                        modifier = Modifier.weight(1f).padding(vertical = Spacing.md)
                    )
                    if (showClose) CoveIconButton(CoveStyledIcons.Close, "Close", onDismiss)
                }
                Box(Modifier.fillMaxWidth().height(1.dp).background(line))
            }
            content()
            if (footer != null) {
                Box(Modifier.fillMaxWidth().height(1.dp).background(line))
                Row(
                    Modifier.fillMaxWidth().background(if (footerContainer != Color.Unspecified) footerContainer else c.card).padding(Spacing.md),
                    horizontalArrangement = Arrangement.spacedBy(Spacing.sm, Alignment.End),
                    verticalAlignment = Alignment.CenterVertically,
                    content = footer
                )
            }
        }
    }
    Dialog(onDismissRequest = onDismiss, properties = props) {
        DialogMotion()
        if (alignTop) {
            Box(
                Modifier.fillMaxSize().clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onDismiss),
                contentAlignment = Alignment.TopCenter
            ) {
                Box(Modifier.padding(top = 72.dp).clickable(enabled = false) {}) { panel() }
            }
        } else panel()
    }
}

/** The dialog window's own way in and out, so it also plays when the caller drops the dialog at once. */
@Composable
private fun DialogMotion() {
    val view = LocalView.current
    SideEffect { (view.parent as? DialogWindowProvider)?.window?.setWindowAnimations(R.style.CoveDialogMotion) }
}

/** Yes / no prompt; [destructive] paints the confirm button red (web `ConfirmModal`). */
@Composable
fun CoveConfirmDialog(
    title: String,
    message: String,
    confirmLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    destructive: Boolean = false,
    dismissLabel: String = "Cancel",
    /** Extra content under the message, such as a checkbox. */
    extra: (@Composable () -> Unit)? = null
) {
    CoveDialog(
        onDismiss = onDismiss, title = title, size = DialogSize.Sm, showClose = false,
        footer = {
            CoveButton(dismissLabel, onDismiss, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
            CoveButton(
                confirmLabel, onConfirm, size = ButtonSize.Sm,
                variant = if (destructive) ButtonVariant.Destructive else ButtonVariant.Default
            )
        }
    ) {
        Text(message, style = CoveType.body, color = CoveTheme.extendedColors.textMuted, modifier = Modifier.padding(Spacing.lg))
        extra?.invoke()
    }
}
