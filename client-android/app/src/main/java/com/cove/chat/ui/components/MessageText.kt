package com.cove.chat.ui.components

import androidx.compose.animation.AnimatedVisibility
import dev.cove.kit.icons.CoveStyledIcons
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.lifecycle.Lifecycle
import com.cove.chat.ui.theme.rememberReducedMotion
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerInputChange
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerEventTimeoutCancellationException
import androidx.compose.ui.input.pointer.changedToUp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.ui.theme.CoveTheme
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

/** Set by a chat row: holding a link then opens the message menu (with "Copy link") instead of copying at once. */
val LocalLinkHold = androidx.compose.runtime.compositionLocalOf<((String) -> Unit)?> { null }

/** Key of the inline content that carries the end-of-line badge (the federation delivery tick). */
private const val END_BADGE_ID = "cove:endBadge"

/**
 * A chat message: Markdown text (bold/italic/strike, inline code, links, mentions), fenced code blocks with a copy
 * button and quotes. A plain message is a single text block and behaves exactly as before; see [MessageTextBody] for
 * the link/long-press behaviour of each text block.
 */
@Composable
fun MessageText(
    text: String,
    color: Color,
    fontSize: TextUnit,
    linkColor: Color,
    modifier: Modifier = Modifier,
    lineHeight: TextUnit = 22.sp,
    onMention: (username: String) -> Unit = {},
    onInvite: ((code: String) -> Unit)? = null,
    onLongPress: (() -> Unit)? = null,
    // The Cove account writes curated Markdown (release notes, notices): its messages render as documents with
    // headings and lists. Everything a person types stays chat markdown. remember() caches the parse per text, so
    // scrolling the message list stays at full speed.
    document: Boolean = false,
    // Small composable drawn at the very end of the last text line (the federation delivery tick). Only for the
    // single text block that makes up an ordinary chat message; bubbles without a text flow use their own row.
    endBadge: (@Composable () -> Unit)? = null,
    // Mention names (lower case, no `@`) that address the reader; those tokens are drawn stronger.
    strongMentions: Set<String> = emptySet(),
    // The search term to mark inside the message the search navigator is on.
    highlightTerm: String = "",
    // Reports the text layout of a single-block message (a bubble reads its last line to tuck the time in after it).
    onTextLayout: ((TextLayoutResult) -> Unit)? = null,
) {
    val blocks = remember(text, document) { parseMarkdown(text, if (document) MdMode.Document else MdMode.Chat) }
    // One tap uncovers every hidden part of this message; kept while the chat is open, also across scrolling.
    var revealed by rememberSaveable(text) { mutableStateOf(false) }
    // Where and when the tap was, for the animation; not saved, so scrolling back shows the text as it is.
    var from by remember(text) { mutableStateOf<DustReveal?>(null) }
    val reveal = Reveal(revealed, from) { at -> from = DustReveal(System.nanoTime(), at); revealed = true }
    MessageBlocks(blocks, text, color, fontSize, linkColor, modifier, lineHeight, onMention, onInvite, onLongPress, endBadge, strongMentions, highlightTerm, onTextLayout, reveal)
}

/** Whether this message's hidden text has been uncovered, from where, and how to uncover it (from a point in root coordinates). */
private class Reveal(val shown: Boolean, val from: DustReveal?, val uncover: (Offset) -> Unit)

@Composable
private fun MessageBlocks(
    blocks: List<MdBlock>, text: String, color: Color, fontSize: TextUnit, linkColor: Color, modifier: Modifier,
    lineHeight: TextUnit, onMention: (String) -> Unit, onInvite: ((String) -> Unit)?, onLongPress: (() -> Unit)?,
    endBadge: (@Composable () -> Unit)? = null,
    strongMentions: Set<String> = emptySet(),
    highlightTerm: String = "",
    onTextLayout: ((TextLayoutResult) -> Unit)? = null,
    reveal: Reveal
) {
    val c = CoveTheme.extendedColors
    val single = blocks.singleOrNull()
    if (blocks.isEmpty() || single is MdBlock.Text) {
        val nodes = (single as? MdBlock.Text)?.children ?: listOf(MdInline.Text(text))
        MessageTextBody(text, nodes, color, fontSize, linkColor, modifier, lineHeight, onMention, onInvite, onLongPress, endBadge, strongMentions, highlightTerm, onTextLayout, reveal)
        return
    }
    
    androidx.compose.foundation.layout.Column(modifier, verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(4.dp)) {
        for (b in blocks) when (b) {
            is MdBlock.Text -> MessageTextBody(text, b.children, color, fontSize, linkColor, Modifier, lineHeight, onMention, onInvite, onLongPress, strongMentions = strongMentions, highlightTerm = highlightTerm, reveal = reveal)
            is MdBlock.Code -> MdCodeBlock(b.value, b.lang, color, fontSize)
            is MdBlock.Math -> MathBlockView(b.value, color, fontSize, c.card)
            is MdBlock.Quote -> Row(Modifier.height(androidx.compose.foundation.layout.IntrinsicSize.Min)) {
                Box(Modifier.width(3.dp).fillMaxHeight().background(linkColor.copy(alpha = 0.6f)))
                MessageBlocks(b.children, text, color.copy(alpha = 0.85f), fontSize, linkColor, Modifier.padding(start = 10.dp), lineHeight, onMention, onInvite, onLongPress, strongMentions = strongMentions, highlightTerm = highlightTerm, reveal = reveal)
            }
            // Headings, lists and rules only appear in document mode (system notices): render them like the
            // release-notes screen does.
            else -> MdBlockView(b, color, linkColor, fontSize, 0)
        }
    }
}

/**
 * A chat message body with tappable links/mentions (see [linkifiedText]) and web-style long-press copy: holding a link
 * copies that URL/email, holding anywhere else copies the whole message. Feedback is a haptic tick, a brief primary
 * flash over the text and a "Copied" pill that pops in above it.
 *
 * The long-press detector never consumes pointer events, so taps still reach links and the row's own click handler;
 * only the release after a *successful* long press is consumed so it does not also toggle the message selection.
 */
@Composable
private fun MessageTextBody(
    text: String,
    nodes: List<MdInline>,
    color: Color,
    fontSize: TextUnit,
    linkColor: Color,
    modifier: Modifier = Modifier,
    lineHeight: TextUnit = 22.sp,
    onMention: (username: String) -> Unit = {},
    onInvite: ((code: String) -> Unit)? = null,
    onLongPress: (() -> Unit)? = null,
    endBadge: (@Composable () -> Unit)? = null,
    strongMentions: Set<String> = emptySet(),
    highlightTerm: String = "",
    onTextLayout: ((TextLayoutResult) -> Unit)? = null,
    reveal: Reveal
) {
    val c = CoveTheme.extendedColors
    val onMentionState = rememberUpdatedState(onMention)
    val onInviteState = rememberUpdatedState(onInvite)
    // Emoji become inline sprites; rebuilt when the style, its index or the custom emoji set changes.
    val emojiEpoch = com.cove.chat.emoji.EmojiEngine.epoch
    val inline = remember(text, fontSize, emojiEpoch) { com.cove.chat.emoji.EmojiInline(fontSize, com.cove.chat.emoji.EmojiText.SCALE_MESSAGE) }
    val codeBackground = c.card
    val mathCtx = rememberMathCtx(fontSize)
    // Formulas become inline content too (laid out once, cached); at most 50 are drawn per message.
    val math = remember(text, mathCtx, color) { MathInline(mathCtx, color, codeBackground) }
    val hasBadge = endBadge != null
    // Which links are this server's invites follows its addresses.
    val ownHosts = com.cove.chat.ui.screens.rememberOwnHosts()
    val body = remember(nodes, linkColor, onInvite != null, ownHosts, inline, hasBadge, strongMentions, math, reveal.shown) {
        buildAnnotatedString {
            appendInlines(nodes, linkColor, codeBackground, { onMentionState.value(it) }, if (onInvite != null) ({ code -> onInviteState.value?.invoke(code) }) else null, inline, strongMentions, math, revealed = reveal.shown)
            // The end badge (delivery tick) rides along after two non-breaking spaces so it hugs the last glyph.
            if (endBadge != null) {
                append("\u00A0\u00A0")
                appendInlineContent(END_BADGE_ID, " ")
            }
        }
    }
    // The matched word inside the message the search navigator is on is marked (same offsets, only styles are added).
    val shown = remember(body, highlightTerm) {
        if (highlightTerm.isBlank()) body else androidx.compose.ui.text.buildAnnotatedString {
            append(body)
            var i = body.text.indexOf(highlightTerm, 0, ignoreCase = true)
            while (i >= 0) {
                addStyle(androidx.compose.ui.text.SpanStyle(background = linkColor.copy(alpha = 0.45f)), i, i + highlightTerm.length)
                i = body.text.indexOf(highlightTerm, i + highlightTerm.length, ignoreCase = true)
            }
        }
    }
    val inlineContent = if (endBadge != null) {
        inline.content + math.content + (END_BADGE_ID to androidx.compose.foundation.text.InlineTextContent(
            androidx.compose.ui.text.Placeholder(12.sp, 12.sp, androidx.compose.ui.text.PlaceholderVerticalAlign.TextBottom)
        ) { _ -> endBadge() })
    } else inline.content + math.content
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    val hidden = remember(body) { body.getStringAnnotations(HIDDEN_TAG, 0, body.length).map { it.start until it.end } }
    val covered = !reveal.shown && hidden.isNotEmpty()
    var uncovered by remember(reveal.from) { mutableStateOf(false) }
    val dusted = hidden.isNotEmpty() && (!reveal.shown || (reveal.from != null && !uncovered))
    var place by remember { mutableStateOf<LayoutCoordinates?>(null) }
    // Read while drawing and tapping, so it always belongs to the text that is on screen.
    val current = rememberUpdatedState({ layout?.takeIf { it.layoutInput.text.text == shown.text } })
    fun uncoverAt(at: Offset?) {
        val box = place?.takeIf { it.isAttached }
        reveal.uncover(if (box == null) Offset.Zero else at?.let { box.localToRoot(it) } ?: box.boundsInRoot().center)
    }
    val uncover = rememberUpdatedState(::uncoverAt)
    val clipboard = LocalClipboardManager.current
    val linkHold = rememberUpdatedState(LocalLinkHold.current)
    val haptic = LocalHapticFeedback.current
    val timeout = LocalViewConfiguration.current.longPressTimeoutMillis
    val flash = remember { Animatable(0f) }
    var copiedTick by remember { mutableIntStateOf(0) }
    var showPill by remember { mutableStateOf(false) }

    LaunchedEffect(copiedTick) {
        if (copiedTick == 0) return@LaunchedEffect
        showPill = true
        flash.snapTo(1f)
        launch { flash.animateTo(0f, tween(900)) }
        delay(1400)
        showPill = false
    }

    val shape = RoundedCornerShape(4.dp)
    // A screen reader hears that there is hidden text, not what it says.
    val hiddenLabel = t("Hidden text")
    val spoken = if (!covered) "" else remember(body, hidden, hiddenLabel) { spokenText(body.text, hidden, hiddenLabel) }
    Box(
        modifier
            .onPlaced { place = it }
            .then(
                if (!covered) Modifier else Modifier
                    .semantics(mergeDescendants = true) {
                        contentDescription = spoken
                        role = Role.Button
                        onClick { uncover.value(null); true }
                    }
                    .onKeyEvent {
                        val press = it.key == Key.Enter || it.key == Key.NumPadEnter || it.key == Key.Spacebar || it.key == Key.DirectionCenter
                        if (press && it.type == KeyEventType.KeyUp) uncover.value(null)
                        press
                    }
                    .focusable()
            )
            .drawBehind { drawRoundRect(linkColor.copy(alpha = 0.28f * flash.value), cornerRadius = CornerRadius(4.dp.toPx())) }
            .pointerInput(body, timeout, onLongPress != null) {
                // Observed in the Initial pass (parent first) so the release after a long press can be consumed before the
                // text's own link handler turns it into a click; nothing is consumed unless a long press actually fires.
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                    val slop = viewConfiguration.touchSlop
                    val onHidden = covered && current.value()?.let { l -> hiddenRects(l, hidden).any { it.contains(down.position) } } == true
                    var tapped: PointerInputChange? = null
                    val longPressed = try {
                        withTimeout(timeout) {
                            while (true) {
                                val change = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == down.id } ?: return@withTimeout
                                val moved = (change.position - down.position).getDistance() > slop
                                if (change.changedToUp() && !moved) tapped = change
                                if (change.changedToUp() || moved) return@withTimeout
                            }
                        }
                        false
                    } catch (_: PointerEventTimeoutCancellationException) {
                        true
                    }
                    // A tap on the cover only uncovers: it does not reach a link or the message row.
                    if (onHidden) tapped?.let { it.consume(); uncover.value(down.position) }
                    if (longPressed) {
                        val offset = layout?.getOffsetForPosition(down.position) ?: -1
                        val link = if (offset >= 0) body.linkAt(offset) else null
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                        val hold = linkHold.value
                        if (onLongPress != null && link == null) {
                            // Holding the text opens the message menu; holding a link adds "Copy link" to it.
                            onLongPress()
                        } else if (hold != null && link != null && !onHidden) {
                            hold(link)
                        } else if (!onHidden) {
                            clipboard.setText(AnnotatedString(link ?: text))
                            copiedTick++
                        }
                        while (true) {
                            val change = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == down.id } ?: break
                            change.consume()
                            if (!change.pressed) break
                        }
                    }
                }
            }
    ) {
        androidx.compose.material3.Text(
            text = shown, color = color, fontSize = fontSize, lineHeight = lineHeight,
            inlineContent = inlineContent,
            // A message reads in the direction of its own text, so an English line in an Arabic UI keeps its punctuation.
            // Start resolves per paragraph from its first strong character, so Latin starts left and Arabic starts right in any UI.
            style = androidx.compose.material3.LocalTextStyle.current.copy(
                textDirection = MessageTextDirection,
                textAlign = MessageTextAlign
            ),
            onTextLayout = { layout = it; onTextLayout?.invoke(it) },
            modifier = if (!dusted) Modifier else {
                val still = rememberReducedMotion()
                val lifecycle by LocalLifecycleOwner.current.lifecycle.currentStateFlow.collectAsState()
                (if (covered) Modifier.clearAndSetSemantics {} else Modifier).spoilerDust(
                    { current.value() }, hidden, color, reveal.from, still, lifecycle.isAtLeast(Lifecycle.State.STARTED)
                ) { uncovered = true }
            }
        )
        AnimatedVisibility(
            visible = showPill,
            modifier = Modifier.align(Alignment.TopEnd).offset(y = (-30).dp),
            enter = fadeIn(tween(120)) + scaleIn(tween(180), initialScale = 0.8f) + slideInVertically(tween(180)) { it / 2 },
            exit = fadeOut(tween(220)) + slideOutVertically(tween(220)) { -it / 2 }
        ) {
            Row(
                Modifier.clip(shape).background(c.popover).border(1.dp, c.border, shape).padding(horizontal = 8.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(CoveStyledIcons.Check, null, tint = c.success, modifier = Modifier.size(14.dp))
                Text("Copied", color = c.textPrimary, fontSize = 12.sp, modifier = Modifier.padding(start = 4.dp))
            }
        }
    }
}

/** [text] with each hidden stretch replaced by [label]. */
internal fun spokenText(text: String, hidden: List<IntRange>, label: String): String {
    val out = StringBuilder()
    var at = 0
    for (r in hidden.sortedBy { it.first }) {
        if (r.first < at) continue // nested in the one before
        out.append(text, at, r.first).append(label)
        at = r.last + 1
    }
    return out.append(text.substring(at)).toString()
}

/** The URL/email under character [offset], without the `mailto:` prefix, or null when it is not on a link. */
private fun AnnotatedString.linkAt(offset: Int): String? =
    getLinkAnnotations(offset, offset + 1).firstNotNullOfOrNull { (it.item as? LinkAnnotation.Url)?.url?.removePrefix("mailto:") }
