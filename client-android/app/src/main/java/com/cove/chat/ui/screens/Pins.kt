package com.cove.chat.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.sp
import com.cove.chat.ui.components.UserAvatar
import com.cove.chat.ui.components.countOf
import com.cove.chat.ui.components.t
import dev.cove.kit.icons.CoveStyledIcons
import com.cove.chat.ui.components.chatCard
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.cove.chat.data.model.PinLogic
import com.cove.chat.data.model.PinnedMessage
import com.cove.chat.ui.components.CoveIconButton
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.mirrorInRtl
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.CoveTextStyle

/** How many marks the bar shows at once; with more pins the window slides with the current one. */
private const val MAX_MARKS = 4

/**
 * The bar under the chat's top bar when the chat has pinned messages: marks showing where you are, a title and the
 * current pin's snippet. Tapping it jumps to that message ([onTap]; the caller then moves [index] on to the next older
 * pin, wrapping after the oldest). The end button opens every pin ([onList]); with a single pin it unpins it, for people
 * who may pin.
 *
 * @param textOf one line naming a pinned message (its text, or what kind of message it is).
 */
@Composable
internal fun PinnedBar(
    pins: List<PinnedMessage>,
    index: Int,
    textOf: (PinnedMessage) -> String,
    canUnpin: Boolean,
    onTap: () -> Unit,
    onList: () -> Unit,
    onUnpin: (PinnedMessage) -> Unit
) {
    if (pins.isEmpty()) return
    val c = CoveTheme.extendedColors
    val current = PinLogic.clamp(index, pins.size)
    val (position, total) = PinLogic.position(current, pins.size)
    val jump = t("Go to pinned message")
    Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.secondary)) {
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min).heightIn(min = 44.dp).padding(end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(
                Modifier.weight(1f).fillMaxHeight().clickable(onClickLabel = jump, onClick = onTap).padding(start = 12.dp, end = 10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                PinMarks(total, current)
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        if (total == 1) "Pinned message" else "Pinned message $position of $total", color = c.link,
                        fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        textOf(pins[current]), color = c.textPrimary, fontSize = 14.sp, lineHeight = 18.sp, maxLines = 1,
                        overflow = TextOverflow.Ellipsis, style = CoveTextStyle.copy(textDirection = TextDirection.Content)
                    )
                }
            }
            if (total > 1) {
                CoveIconButton(PinIcons.List, "All pinned messages", onList, size = 44.dp, iconSize = 20.dp, tint = c.textMuted, mirrorInRtl = true)
            } else if (canUnpin) {
                CoveIconButton(PinIcons.Off, "Unpin", { onUnpin(pins[current]) }, size = 44.dp, iconSize = 20.dp, tint = c.textMuted)
            }
        }
        com.cove.chat.ui.components.SectionDivider()
    }
}

/** The marks beside the bar's text, one per pin: the newest pin (index 0) is the bottom one. */
@Composable
private fun PinMarks(total: Int, current: Int) {
    val color = CoveTheme.extendedColors.link
    val first = PinLogic.firstMark(current, total, MAX_MARKS)
    Column(Modifier.width(3.dp).height(30.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        for (i in (first until minOf(first + MAX_MARKS, total)).reversed()) {
            Box(Modifier.weight(1f).fillMaxWidth().clip(RoundedCornerShape(2.dp)).background(if (i == current) color else color.copy(alpha = 0.33f)))
        }
    }
}

/** Every pin in a bottom sheet: who sent it and when (tap to jump), and Unpin for people who may pin. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PinnedListSheet(
    pins: List<PinnedMessage>,
    textOf: (PinnedMessage) -> String,
    senderOf: (PinnedMessage) -> String,
    avatarOf: (PinnedMessage) -> String?,
    timeOf: (PinnedMessage) -> String,
    canUnpin: Boolean,
    onJump: (PinnedMessage) -> Unit,
    onUnpin: (PinnedMessage) -> Unit,
    onDismiss: () -> Unit
) {
    val c = CoveTheme.extendedColors
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp),
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(start = 8.dp, end = 8.dp, bottom = 8.dp)) {
            if (pins.isEmpty()) {
                com.cove.chat.ui.components.EmptyState(
                    title = "No pinned messages", message = "Pin a message to keep it handy.",
                    doodle = com.cove.chat.ui.doodles.Doodle.EmptyPins, modifier = Modifier.padding(vertical = 0.dp)
                )
            } else {
                Text(
                    countOf(pins.size, "pinned message"), color = c.textMuted, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp)
                )
                LazyColumn(Modifier.heightIn(max = (LocalConfiguration.current.screenHeightDp * 0.6f).dp)) {
                    items(pins.size, key = { pins[it].messageId }) { i ->
                        val pin = pins[i]
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Row(
                                Modifier.weight(1f).heightIn(min = 48.dp).clip(RoundedCornerShape(8.dp)).clickable { onJump(pin) }
                                    .padding(horizontal = 8.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                UserAvatar(pin.message.senderId, size = 32.dp, avatarId = avatarOf(pin))
                                Spacer(Modifier.width(10.dp))
                                Column(Modifier.weight(1f)) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Text(
                                            senderOf(pin), color = c.textPrimary, fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold,
                                            maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false).alignByBaseline()
                                        )
                                        Text(timeOf(pin), color = c.textMuted, fontSize = 12.sp, maxLines = 1, modifier = Modifier.alignByBaseline())
                                    }
                                    Text(
                                        textOf(pin), color = c.textPrimary.copy(alpha = 0.86f), fontSize = 14.sp, lineHeight = 18.sp, maxLines = 1,
                                        overflow = TextOverflow.Ellipsis, style = CoveTextStyle.copy(textDirection = TextDirection.Content)
                                    )
                                }
                            }
                            if (canUnpin) CoveIconButton(PinIcons.Off, "Unpin", { onUnpin(pin) }, size = 44.dp, iconSize = 20.dp, tint = c.textPrimary)
                        }
                    }
                }
            }
        }
    }
}

/** The small "Alice pinned a message" line under a message; tapping it jumps to the pinned message. */
@Composable
internal fun PinEventLine(actor: String, onClick: () -> Unit) {
    val c = CoveTheme.extendedColors
    Box(Modifier.fillMaxWidth().padding(vertical = 6.dp), contentAlignment = Alignment.Center) {
        Row(
            (if (com.cove.chat.ui.components.MessageLayoutSettings.bubbles) Modifier.chatCard(CircleShape) else Modifier.clip(CircleShape).background(c.card)).clickable(onClick = onClick).padding(horizontal = 12.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Icon(PinIcons.Pin, null, tint = c.textMuted, modifier = Modifier.size(12.dp).mirrorInRtl())
            Text("$actor pinned a message", color = c.textMuted, fontSize = CoveType.caption.fontSize, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** The upright pushpin icons of the web client (`components/icons/pins.tsx`); the icon pack has no such pins. */
internal object PinIcons {
    private const val PIN = "M9 3.75h6M10 3.75v5.1c0 .5-.2.95-.56 1.3L7.3 12.2c-.5.48-.8 1.1-.8 1.8v.75h11V14c0-.7-.3-1.32-.8-1.8l-2.14-2.05c-.36-.35-.56-.8-.56-1.3v-5.1M12 14.75v5.5"

    val Pin: ImageVector by lazy { icon("Pin") { stroke(PIN) } }

    /** The pin with a slash, and a gap cut in the pin beside it. */
    val Off: ImageVector by lazy {
        icon("PinOff") {
            addGroup(clipPathData = addPathNodes("M0 -.36L24 23.64V24H0ZM4.04 0H24V19.96Z"))
            stroke(PIN)
            clearGroup()
            stroke("M4 4L20 20")
        }
    }

    /** A pin beside three lines: the list of pinned messages. */
    val List: ImageVector by lazy {
        icon("PinList") {
            addGroup(scaleX = 0.82f, scaleY = 0.82f, translationX = -3.2f, translationY = -0.6f)
            stroke(PIN)
            clearGroup()
            stroke("M15.5 7H21M15.5 12H21M15.5 17H21")
        }
    }

    private fun icon(name: String, paths: ImageVector.Builder.() -> Unit): ImageVector =
        ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f).apply(paths).build()

    private fun ImageVector.Builder.stroke(data: String) {
        addPath(addPathNodes(data), stroke = SolidColor(Color.Black), strokeLineWidth = 1.7f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round)
    }
}
