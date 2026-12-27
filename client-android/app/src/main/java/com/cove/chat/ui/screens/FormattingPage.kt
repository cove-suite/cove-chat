package com.cove.chat.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.MessageText
import com.cove.chat.ui.components.SectionDivider
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.t
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveTextStyle

/** The full formatting guide on the website, in the given language when the site has it (English sits at the root). */
internal fun formattingGuideUrl(language: String): String {
    val base = language.substringBefore('-')
    val prefix = if (base in setOf("fa", "ar", "ru", "tr")) "/$base" else ""
    return "https://covechat.dev$prefix/docs/clients/message-formatting/"
}

/**
 * Settings > Formatting (the web client's `FormattingTab`): the Markdown, code and maths syntax a message understands.
 * The last column renders the examples with the message renderer, so it shows what a message will look like.
 */
@Composable
fun FormattingPage() {
    val c = CoveTheme.extendedColors
    val uri = LocalUriHandler.current
    Column(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().padding(bottom = 8.dp)) {
            listOf("Style" to 0.28f, "You type" to 0.40f, "You get" to 0.32f).forEach { (title, weight) ->
                Text(title, color = c.textMuted, fontSize = 13.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(weight).padding(end = 8.dp))
            }
        }
        SyntaxRow("Bold", "**bold**") { Example("**${t("bold")}**") }
        SyntaxRow("Italic", "*italic*") { Example("*${t("italic")}*") }
        SyntaxRow("Underline", "++under++") { Example("++${t("under")}++") }
        SyntaxRow("Strikethrough", "~~done~~") { Example("~~${t("done")}~~") }
        SyntaxRow("Hidden text", "||secret||") { Example("||${t("secret")}||") }
        SyntaxRow("Code", "`code`") { Example("`${t("code")}`") }
        SyntaxRow("Link", "[Cove](https://covechat.dev)") { Example("[Cove](https://covechat.dev)") }
        SyntaxRow("Quote", "> quote") { Example("> ${t("quote")}") }
        SyntaxRow("Code block", "```python") { Text("Coloured code on its own lines", color = c.textMuted, fontSize = 14.sp) }
        SyntaxRow("Maths", "\$a^2 + b^2\$") { Example("\$a^2 + b^2\$") }
        SectionDivider()
        Spacer(Modifier.height(14.dp))
        val note = buildAnnotatedString {
            val parts = t("Write %s for a dollar sign. Prices like \$5 stay as they are.").split("%s", limit = 2)
            append(parts[0])
            // Isolated, so the backslash stays before the dollar sign in right-to-left text.
            append('\u2066')
            withStyle(SpanStyle(fontFamily = FontFamily.Monospace, color = c.textPrimary, background = c.card)) { append("\\$") }
            append('\u2069')
            append(parts.getOrElse(1) { "" })
        }
        androidx.compose.material3.Text(note, color = c.textMuted, fontSize = 12.sp, lineHeight = 20.sp, style = contentDirectionStyle())
        Box(
            Modifier.heightIn(min = 44.dp).clickable { runCatching { uri.openUri(formattingGuideUrl(AppLanguage.code)) } },
            contentAlignment = Alignment.CenterStart
        ) {
            Text("Open the full guide", color = c.link, fontSize = 14.sp, textDecoration = TextDecoration.Underline)
        }
    }
}

/** One row of the cheat sheet: the style's name, the syntax to type, and how it looks. */
@Composable
private fun SyntaxRow(name: String, syntax: String, result: @Composable () -> Unit) {
    val c = CoveTheme.extendedColors
    SectionDivider()
    Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(name, color = c.textPrimary, fontSize = 14.sp, modifier = Modifier.weight(0.28f).padding(end = 8.dp))
        androidx.compose.material3.Text(
            syntax, color = c.textMuted, fontSize = 13.sp, style = CoveTextStyle.copy(fontFamily = FontFamily.Monospace, textDirection = TextDirection.Ltr),
            modifier = Modifier.weight(0.40f).padding(end = 8.dp)
        )
        Box(Modifier.weight(0.32f)) { result() }
    }
}

@Composable
private fun Example(source: String) {
    val c = CoveTheme.extendedColors
    MessageText(source, color = c.textPrimary, fontSize = 14.sp, linkColor = c.link)
}
