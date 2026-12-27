package com.cove.chat.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import com.cove.chat.ui.components.centreLetters
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.Text
import dev.cove.kit.icons.CoveStyledIcons
import com.cove.chat.ui.theme.CoveTheme

/** Why the user cannot write in a chat (web `composer-restriction.ts`); the text is the notice, or the name of the
 * one action that takes the composer's place (web `ComposerAction`). */
enum class ComposerRestriction(val message: String, val isAction: Boolean = false) {
    System("This is a system conversation. You can't reply here."),
    Blocked("Unblock", isAction = true),
    BlockedBot("Restart", isAction = true),
    Deleted("Delete chat", isAction = true);

    companion object {
        /**
         * Whether the composer must give way to an action or a one-line notice; the bar keeps its place and height. An
         * account that is gone comes before a block: unblocking it would lead nowhere.
         */
        fun of(isSystemChat: Boolean, peerBlocked: Boolean, peerIsBot: Boolean = false, peerDeleted: Boolean = false): ComposerRestriction? = when {
            isSystemChat -> System
            peerDeleted -> Deleted
            peerBlocked -> if (peerIsBot) BlockedBot else Blocked
            else -> null
        }
    }
}

/**
 * Stands in for the composer where the user cannot write (web `ComposerNotice`): the same bar (secondary fill, hairline
 * on top, 52dp), no input, and one muted line, centred, that says why.
 */
@Composable
fun ComposerNotice(reason: ComposerRestriction, modifier: Modifier = Modifier) {
    val c = CoveTheme.extendedColors
    Column(modifier.fillMaxWidth().barFill(MaterialTheme.colorScheme.secondary)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(c.barEdge))
        Row(
            Modifier.fillMaxWidth().height(52.dp).padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically
        ) {
            androidx.compose.material3.Icon(CoveStyledIcons.Lock, null, tint = c.textMuted, modifier = Modifier.size(14.dp))
            Text(reason.message, color = c.textMuted, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        }
    }
}

/**
 * Stands in for the composer where one action is all there is to do: the whole bar is the button, with only the name of
 * the action in the middle. Any action that replaces the message box uses this bar.
 */
@Composable
fun ComposerAction(reason: ComposerRestriction, busy: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val c = CoveTheme.extendedColors
    Column(
        modifier.fillMaxWidth().barFill(MaterialTheme.colorScheme.secondary)
            .clickable(enabled = !busy, role = Role.Button, onClick = onClick)
    ) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(c.barEdge))
        Box(Modifier.fillMaxWidth().height(52.dp).padding(horizontal = 16.dp).alpha(if (busy) 0.6f else 1f), contentAlignment = Alignment.Center) {
            Text(
                AppLanguage.uppercase(AppLanguage.translate(reason.message)), color = MaterialTheme.colorScheme.error,
                fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.centreLetters(AppLanguage.translate(reason.message), 14.sp, 52.dp)
            )
        }
    }
}

/** The bar's colour, down to the bottom edge of the screen: the chat keeps its content above the system's bar. */
@Composable
private fun Modifier.barFill(color: Color): Modifier {
    val under = WindowInsets.navigationBars.getBottom(LocalDensity.current)
    return drawBehind { drawRect(color, size = Size(size.width, size.height + under)) }
}
