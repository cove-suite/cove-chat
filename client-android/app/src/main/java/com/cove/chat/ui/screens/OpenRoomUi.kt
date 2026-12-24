package com.cove.chat.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import com.cove.chat.CoveApp
import com.cove.chat.rtc.OpenRoom
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveDialog
import com.cove.chat.ui.components.CoveListRow
import com.cove.chat.ui.components.DialogSize
import com.cove.chat.ui.components.SectionDivider
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.UserAvatar
import com.cove.chat.ui.components.isolate
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Motion
import com.cove.chat.ui.theme.Spacing
import com.cove.chat.ui.theme.rememberReducedMotion
import dev.cove.kit.icons.CoveStyledIcons

/** The open room's entry above the chats: who is inside and a Join button. Gone while the server has no room. */
@Composable
internal fun OpenRoomEntry(onJoin: () -> Unit) {
    val room = CoveApp.instance.openRoom
    val enabled by room.enabled.collectAsState()
    val people by room.people.collectAsState()
    val c = CoveTheme.extendedColors
    val reduced = rememberReducedMotion()
    AnimatedVisibility(
        visible = enabled,
        enter = expandVertically(Motion.move(reduced)) + fadeIn(Motion.move(reduced)),
        exit = shrinkVertically(Motion.move(reduced)) + fadeOut(Motion.move(reduced, Motion.FAST))
    ) {
        Column {
            CoveListRow(
                title = OpenRoom.NAME,
                subtitle = OpenRoom.namesLine(people.map { it.username }, ::t, ::isolate, if (AppLanguage.code == "fa" || AppLanguage.code == "ar") "، " else ", "),
                fullBleed = true,
                leading = {
                    Box(Modifier.size(40.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary.copy(alpha = 0.14f)), contentAlignment = Alignment.Center) {
                        Icon(CoveStyledIcons.Headphones, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
                    }
                },
                trailing = {
                    if (people.isNotEmpty()) {
                        Row(Modifier.padding(end = Spacing.sm), horizontalArrangement = Arrangement.spacedBy((-8).dp)) {
                            people.take(3).forEach { p ->
                                UserAvatar(p.userId, size = 24.dp, modifier = Modifier.border(1.dp, c.card, CircleShape), avatarId = p.avatarId)
                            }
                        }
                    }
                    CoveButton("Join", onJoin, size = ButtonSize.Sm, variant = if (people.isEmpty()) ButtonVariant.Outline else ButtonVariant.Default)
                }
            )
            SectionDivider()
        }
    }
}

/** Says why the open room closed on this phone, or would not open. */
@Composable
internal fun OpenRoomNoticeDialog() {
    val room = CoveApp.instance.openRoom
    val notice by room.notice.collectAsState()
    val shown = notice ?: return
    CoveDialog(
        onDismiss = room::dismissNotice, title = OpenRoom.NAME, size = DialogSize.Sm, showClose = false,
        footer = { CoveButton("OK", room::dismissNotice, size = ButtonSize.Sm) }
    ) {
        Text(shown.text, style = CoveType.body, color = CoveTheme.extendedColors.textMuted, modifier = Modifier.padding(Spacing.lg))
    }
}
