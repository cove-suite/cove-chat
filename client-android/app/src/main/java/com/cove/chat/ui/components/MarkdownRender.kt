package com.cove.chat.ui.components

import androidx.compose.foundation.background
import dev.cove.kit.icons.CoveStyledIcons
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.ui.screens.InviteLinks
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.codeColors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.delay

/** Appends [nodes] to this builder with the shared Markdown styling (see client-web `components/markdown-text.tsx`). */
fun AnnotatedString.Builder.appendInlines(
    nodes: List<MdInline>,
    linkColor: Color,
    codeBackground: Color,
    onMention: ((username: String) -> Unit)? = null,
    onInvite: ((code: String) -> Unit)? = null,
    emoji: com.cove.chat.emoji.EmojiInline? = null,
    /** Lower-case names (without `@`) that mean the reader (their username, everyone, here): drawn stronger. */
    strongMentions: Set<String> = emptySet(),
    /** Draws formulas as inline content; without it a formula is shown as its source in monospace. */
    math: MathInline? = null,
    /** Hidden text has been uncovered. While it is covered, nothing inside it can be tapped. */
    revealed: Boolean = true,
    inert: Boolean = false
) {
    val underline = TextLinkStyles(SpanStyle(color = linkColor, textDecoration = TextDecoration.Underline))
    fun link(href: String): LinkAnnotation {
        val invite = if (onInvite != null) InviteLinks.ownCode(href) else null
        // A channel invite opens in the app (join card) instead of the browser; the default handler opens everything else.
        return if (invite != null) LinkAnnotation.Url(href, underline) { onInvite?.invoke(invite) } else LinkAnnotation.Url(href, underline)
    }
    fun AnnotatedString.Builder.linked(href: String, content: AnnotatedString.Builder.() -> Unit) {
        if (inert) withStyle(underline.style ?: SpanStyle()) { content() } else withLink(link(href)) { content() }
    }
    fun AnnotatedString.Builder.children(c: List<MdInline>, quiet: Boolean = inert) =
        appendInlines(c, linkColor, codeBackground, onMention, onInvite, emoji, strongMentions, math, revealed, quiet)
    for (n in nodes) when (n) {
        is MdInline.Text -> if (emoji != null) with(emoji) { appendWithEmoji(n.value) } else append(n.value)
        is MdInline.Code -> withStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = codeBackground)) { append(n.value) }
        is MdInline.Styled -> {
            val style = when (n.kind) {
                MdInline.Kind.Bold -> SpanStyle(fontWeight = FontWeight.SemiBold)
                MdInline.Kind.Italic -> SpanStyle(fontStyle = FontStyle.Italic)
                MdInline.Kind.Strike -> SpanStyle(textDecoration = TextDecoration.LineThrough)
                MdInline.Kind.Underline -> SpanStyle(textDecoration = TextDecoration.Underline)
                MdInline.Kind.Spoiler -> SpanStyle(background = if (revealed) linkColor.copy(alpha = 0.14f) else Color.Unspecified)
            }
            if (n.kind == MdInline.Kind.Spoiler) {
                pushStringAnnotation(HIDDEN_TAG, "")
                withStyle(style) { children(n.children, quiet = inert || !revealed) }
                pop()
            } else withStyle(style) { children(n.children) }
        }
        is MdInline.Link -> linked(n.href) { appendInlines(n.children, linkColor, codeBackground, null, null, emoji, revealed = revealed, inert = inert) }
        is MdInline.Math ->
            if (math != null) with(math) { appendMath(n.value, n.display) }
            else withStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = codeBackground)) { append(if (n.display) "$$" + n.value + "$$" else "$" + n.value + "$") }
        is MdInline.Auto -> linked(n.href) { append(n.value) }
        is MdInline.Mention -> {
            val strong = n.value.removePrefix("@").lowercase() in strongMentions
            val style = if (strong) SpanStyle(color = linkColor, fontWeight = FontWeight.Bold, background = linkColor.copy(alpha = 0.22f))
            else SpanStyle(color = linkColor, fontWeight = FontWeight.Medium)
            if (onMention == null || inert) {
                withStyle(style) { append(n.value) }
            } else {
                withLink(LinkAnnotation.Clickable(n.value, TextLinkStyles(style)) { onMention(n.value.removePrefix("@")) }) { append(n.value) }
            }
        }
    }
}

/** Longest a code block grows before it collapses to a "Show all N lines" row (the same 15 as the web client). */
private const val COLLAPSE_LINES = 15

/**
 * Fenced code block: a header with the language and a copy button, the coloured code (plain first, coloured as soon as
 * the tokens are ready; tokens are cached), and a collapse to 15 lines for long blocks. The code itself is selectable.
 */
@Composable
fun MdCodeBlock(code: String, lang: String, textColor: Color, fontSize: TextUnit, modifier: Modifier = Modifier) {
    val c = CoveTheme.extendedColors
    val cc = codeColors()
    val clipboard = LocalClipboardManager.current
    var copied by remember { mutableStateOf(false) }
    // Saved with the message row (the chat list keys rows by message id), so scrolling away and back keeps it open or closed.
    var expanded by rememberSaveable(code) { mutableStateOf(false) }
    LaunchedEffect(copied) {
        if (copied) { delay(1400); copied = false }
    }
    val shape = RoundedCornerShape(6.dp)
    val lines = remember(code) { code.count { it == '\n' } + 1 }
    val collapsible = lines > COLLAPSE_LINES
    val tokens by produceState<List<CodeToken>?>(null, code, lang) {
        value = withContext(Dispatchers.Default) { highlightCode(lang, code) }
    }
    val shown = remember(tokens, cc, code) {
        val toks = tokens
        if (toks == null) AnnotatedString(code) else buildAnnotatedString {
            for (t in toks) {
                val color = when (t.kind) {
                    TokenKind.Keyword -> cc.keyword
                    TokenKind.String -> cc.string
                    TokenKind.Comment -> cc.comment
                    TokenKind.Number -> cc.number
                    TokenKind.Type -> cc.type
                    TokenKind.Function -> cc.function
                    null -> null
                }
                if (color == null) append(t.text)
                else withStyle(SpanStyle(color = color, fontStyle = if (t.kind == TokenKind.Comment) FontStyle.Italic else null)) { append(t.text) }
            }
        }
    }
    val codeSize = fontSize * 0.9f
    Column(modifier.fillMaxWidth().clip(shape).background(cc.bg).border(1.dp, c.border, shape)) {
        Row(Modifier.fillMaxWidth().padding(start = 10.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(if (lang.isBlank()) t("Code") else lang, color = cc.comment, fontSize = 11.sp, modifier = Modifier.weight(1f))
            val label = t(if (copied) "Copied" else "Copy code")
            Box(
                Modifier.size(40.dp).clip(RoundedCornerShape(4.dp)).clickable(onClickLabel = label) { clipboard.setText(AnnotatedString(code)); copied = true },
                contentAlignment = Alignment.Center
            ) {
                Icon(if (copied) CoveStyledIcons.Check else CoveStyledIcons.Copy, label, tint = if (copied) c.success else cc.comment, modifier = Modifier.size(16.dp))
            }
        }
        SelectionContainer {
            androidx.compose.material3.Text(
                shown, color = textColor, fontSize = codeSize, fontFamily = FontFamily.Monospace, lineHeight = codeSize * 1.4f,
                softWrap = false,
                maxLines = if (collapsible && !expanded) COLLAPSE_LINES else Int.MAX_VALUE,
                modifier = Modifier.horizontalScroll(rememberScrollState()).padding(start = 10.dp, end = 10.dp, bottom = 8.dp)
            )
        }
        if (collapsible) {
            Row(
                Modifier.fillMaxWidth().clickable { expanded = !expanded }.padding(vertical = 10.dp),
                horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically
            ) {
                Text(if (expanded) t("Show less") else t("Show all %d lines").format(lines), color = c.textMuted, fontSize = 12.sp)
            }
        }
    }
}

/**
 * Renders a release note / changelog body: headings, lists, quotes, code and links. Everything goes through
 * [parseMarkdown] in [MdMode.Document], so no raw HTML is ever interpreted; links open in the browser via the
 * default URL handler, and only http(s)/mailto targets are created.
 */
@Composable
fun MarkdownDocument(text: String, color: Color, linkColor: Color, fontSize: TextUnit, modifier: Modifier = Modifier) {
    val blocks = remember(text) { parseMarkdown(text, MdMode.Document) }
    SelectionContainer {
        Column(modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            for (b in blocks) MdBlockView(b, color, linkColor, fontSize, 0)
        }
    }
}

@Composable
internal fun MdBlockView(block: MdBlock, color: Color, linkColor: Color, fontSize: TextUnit, depth: Int) {
    val c = CoveTheme.extendedColors
    val codeBg = c.card
    when (block) {
        is MdBlock.Text -> {
            val body = remember(block, linkColor) { buildAnnotatedString { appendInlines(block.children, linkColor, codeBg) } }
            Text(body, color = color, fontSize = fontSize, lineHeight = fontSize * 1.45f)
        }
        is MdBlock.Heading -> {
            val body = remember(block, linkColor) { buildAnnotatedString { appendInlines(block.children, linkColor, codeBg) } }
            val scale = when (block.level) { 1 -> 1.35f; 2 -> 1.2f; 3 -> 1.1f; else -> 1f }
            Text(body, color = if (block.level >= 6) c.textMuted else c.textPrimary, fontSize = fontSize * scale, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 6.dp))
        }
        is MdBlock.Code -> MdCodeBlock(block.value, block.lang, color, fontSize)
        is MdBlock.Math -> MathBlockView(block.value, color, fontSize, codeBg)
        is MdBlock.Quote -> Row(Modifier.height(IntrinsicSize.Min)) {
            Box(Modifier.width(3.dp).fillMaxHeight().background(linkColor.copy(alpha = 0.6f)))
            Column(Modifier.padding(start = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                for (child in block.children) MdBlockView(child, color, linkColor, fontSize, depth + 1)
            }
        }
        is MdBlock.ListBlock -> Column(Modifier.padding(start = (if (depth > 0) 4 else 0).dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            block.items.forEachIndexed { index, item ->
                Row {
                    Text(if (block.ordered) "${block.start + index}." else "•", color = c.textMuted, fontSize = fontSize, modifier = Modifier.width(22.dp))
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        for (child in item) MdBlockView(child, color, linkColor, fontSize, depth + 1)
                    }
                }
            }
        }
        MdBlock.Rule -> Box(Modifier.fillMaxWidth().padding(vertical = 4.dp).height(1.dp).background(c.border))
    }
}
