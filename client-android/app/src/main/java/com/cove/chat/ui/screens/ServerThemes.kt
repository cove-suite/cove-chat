package com.cove.chat.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import com.cove.chat.CoveApp
import com.cove.chat.themes.ThemeMode
import com.cove.chat.themes.ThemeState
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * The themes plugins put on this server, under the built-in and own ones. Each file passes the same validator as an
 * imported one, and nothing is applied until the person picks Preview or Install.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ServerThemesSection(mode: ThemeMode) {
    val app = CoveApp.instance
    val on by app.serverFeatures.plugins.collectAsState()
    if (!on) return
    val themes by produceState(emptyList<ThemeImport.Ready>()) {
        val list = app.apiClient.serverThemes().getOrDefault(emptyList())
        val ready = mutableListOf<ThemeImport.Ready>()
        for (t in list) {
            val bytes = app.apiClient.serverThemeFile(t.id, t.sha256).getOrNull() ?: continue
            // A file the validator refuses is left out: there is nothing to pick.
            (withContext(Dispatchers.Default) { inspectThemeBytes(bytes) } as? ThemeImport.Ready)?.let { ready += it; value = ready.toList() }
        }
    }
    var offered by remember { mutableStateOf<ThemeImport.Ready?>(null) }
    if (themes.isEmpty()) return

    Spacer(Modifier.height(Spacing.xl))
    Text(AppLanguage.uppercase(AppLanguage.translate("From this server")), color = CoveTheme.extendedColors.textMuted, fontSize = CoveType.caption.fontSize, fontWeight = FontWeight.Bold)
    Spacer(Modifier.height(Spacing.md))
    FlowRow(horizontalArrangement = Arrangement.spacedBy(Spacing.sm), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
        themes.forEach { t -> ThemeTile(t.theme, ThemeState.active.id == t.theme.id, mode) { offered = t } }
    }
    offered?.let { ThemeOfferDialog(it, onDismiss = { offered = null }, onDone = { offered = null }) }
}
