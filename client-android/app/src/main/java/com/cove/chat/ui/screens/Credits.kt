package com.cove.chat.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.cove.chat.CoveApp
import com.cove.chat.data.model.AttributionEntry
import com.cove.chat.ui.components.CoveDialog
import com.cove.chat.ui.components.DialogSize
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing

/**
 * Credits for the emoji styles and sticker packs the server ships, as their licences require (web `CreditsDialog`).
 * The list is the server's own, so it cannot drift from what is shipped.
 */
@Composable
internal fun CreditsDialog(onDismiss: () -> Unit) {
    val c = CoveTheme.extendedColors
    var items by remember { mutableStateOf<List<AttributionEntry>?>(null) }
    var failed by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { CoveApp.instance.apiClient.getAttribution().fold({ items = it }, { failed = true }) }

    CoveDialog(onDismiss = onDismiss, title = "Credits", size = DialogSize.Md) {
        Column(
            Modifier.fillMaxWidth().heightIn(max = 480.dp).verticalScroll(rememberScrollState()).padding(Spacing.lg),
            verticalArrangement = Arrangement.spacedBy(Spacing.md)
        ) {
            Text("Artwork shipped with this server.", color = c.textMuted, fontSize = CoveType.label.fontSize)
            val list = items
            when {
                failed -> Text("Credits could not be loaded.", color = c.textMuted, fontSize = CoveType.label.fontSize)
                list == null -> Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
                }
                else -> listOf("emoji_style" to "Emoji styles", "sticker" to "Sticker packs").forEach { (kind, title) ->
                    val group = list.filter { it.kind == kind }
                    if (group.isNotEmpty()) {
                        Text(title, color = c.textMuted, fontSize = CoveType.caption.fontSize, fontWeight = FontWeight.Bold)
                        group.forEach { entry ->
                            Column {
                                Text("${entry.name} · ${entry.license}", color = c.textPrimary, style = CoveType.label, fontWeight = FontWeight.Medium)
                                if (entry.attribution.isNotBlank()) Text(entry.attribution, color = c.textMuted, fontSize = CoveType.label.fontSize)
                                if (entry.source.isNotBlank()) Text(entry.source, color = c.textMuted, fontSize = CoveType.caption.fontSize)
                            }
                        }
                    }
                }
            }
            // Part of the app, so listed whatever the server answers.
            Column {
                Text("TinyASR · Apache-2.0", color = c.textPrimary, style = CoveType.label, fontWeight = FontWeight.Medium)
                Text("github.com/dkaraush/tinyasr", color = c.textMuted, fontSize = CoveType.caption.fontSize)
            }
        }
    }
}
