package com.cove.chat.ui.screens

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.cove.chat.CoveApp
import com.cove.chat.data.model.PluginInspection
import com.cove.chat.data.model.PluginItem
import com.cove.chat.data.model.PluginPermissions
import com.cove.chat.data.remote.ApiException
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.ButtonSize
import com.cove.chat.ui.components.ButtonVariant
import com.cove.chat.ui.components.CoveButton
import com.cove.chat.ui.components.CoveConfirmDialog
import com.cove.chat.ui.components.CoveDialog
import com.cove.chat.ui.components.CoveIconButton
import com.cove.chat.ui.components.CoveListRow
import com.cove.chat.ui.components.CoveSwitch
import com.cove.chat.ui.components.CoveTextField
import com.cove.chat.ui.components.DialogSize
import com.cove.chat.ui.components.ErrorBanner
import com.cove.chat.ui.components.FormField
import com.cove.chat.ui.components.Text
import com.cove.chat.ui.components.adm
import com.cove.chat.ui.components.rememberTabEnter
import com.cove.chat.ui.components.slidingMarker
import com.cove.chat.ui.components.VerifiedBadgeIcon
import com.cove.chat.ui.theme.CoveShapes
import com.cove.chat.ui.theme.CoveTheme
import com.cove.chat.ui.theme.CoveType
import com.cove.chat.ui.theme.Spacing
import dev.cove.kit.icons.CoveStyledIcons
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** A file the server has inspected, waiting for the admin's yes. [target] is set when it updates that plugin. */
private class Review(val bytes: ByteArray, val inspection: PluginInspection, val target: String?)

private fun pluginError(e: Throwable): String = PluginLogic.errorText(e.message, (e as? ApiException)?.details)

/** The whole file, or null when it cannot be read; one byte more than the limit tells an oversized one apart. */
private suspend fun readPluginFile(context: Context, uri: Uri): ByteArray? = withContext(Dispatchers.IO) {
    runCatching {
        context.contentResolver.openInputStream(uri)?.use { input ->
            val out = java.io.ByteArrayOutputStream()
            val buf = ByteArray(64 * 1024)
            while (out.size() <= PluginLogic.MAX_BYTES) {
                val n = input.read(buf)
                if (n < 0) break
                out.write(buf, 0, n)
            }
            out.toByteArray()
        }
    }.getOrNull()
}

/** Server admin > Plugins: everything that extends the server, on one list. */
@Composable
internal fun PluginsPanel(onOpenMarketplace: () -> Unit) {
    val app = CoveApp.instance
    val api = app.apiClient
    val c = CoveTheme.extendedColors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val list = rememberLoader { api.adminPlugins() }
    var filter by remember { mutableStateOf(PluginFilter.All) }
    var checking by remember { mutableStateOf(false) }
    var review by remember { mutableStateOf<Review?>(null) }
    var target by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf<String?>(null) }
    var toRemove by remember { mutableStateOf<PluginItem?>(null) }
    var toConfirm by remember { mutableStateOf<PluginItem?>(null) }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        val updating = target
        checking = true
        error = null
        scope.launch {
            val bytes = readPluginFile(context, uri)
            when {
                bytes == null -> error = adm("plugins.errors.package_bad_zip")
                bytes.size > PluginLogic.MAX_BYTES -> error = adm("plugins.errors.package_too_large")
                else -> api.inspectPlugin(bytes).fold({ review = Review(bytes, it, updating) }, { error = pluginError(it) })
            }
            checking = false
        }
    }
    fun pick(updating: String?) {
        target = updating
        picker.launch(arrayOf("*/*"))
    }

    suspend fun switch(item: PluginItem, on: Boolean, password: String?): Result<Unit> = when (item.source) {
        "plugin" -> api.switchPlugin(item.id, on, password)
        "package" -> api.switchBotPackage(item.id, on, password)
        "manual" -> api.switchServerPack(item.id, on)
        else -> api.updateBot(item.id, com.cove.chat.bots.UpdateBotRequest(disabled = !on)).map { }
    }

    fun switched(item: PluginItem, on: Boolean) {
        toast(context, adm(if (on) "plugins.switched_on" else "plugins.switched_off", "name" to item.name))
        list.reload()
    }

    fun run(item: PluginItem, done: String, call: suspend () -> Result<*>) {
        busy = item.id
        error = null
        scope.launch {
            call().fold({ toast(context, done); list.reload() }, { error = pluginError(it) })
            busy = null
        }
    }

    fun openWeb() {
        val url = app.preferencesManager.serverUrl.trim()
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    Text(adm("plugins.description"), color = c.textMuted, style = CoveType.label)
    Spacer(Modifier.height(Spacing.md))
    error?.let { ErrorBanner(it); Spacer(Modifier.height(Spacing.md)) }
    list.Await { data ->
        if (data.canInstall) {
            CoveButton(adm("plugins.add"), { pick(null) }, loading = checking)
            if (checking) Text(adm("plugins.checking"), color = c.textMuted, style = CoveType.caption)
        } else {
            AdminCard { Text(adm("plugins.moderator_note"), color = c.textMuted, style = CoveType.label) }
        }
        Spacer(Modifier.height(Spacing.md))
        FilterTabs(filter, data.items.size) { filter = it }
        Spacer(Modifier.height(Spacing.md))
        val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
        val items = PluginLogic.filter(data.items, filter)
        Box(rememberTabEnter(filter.ordinal, rtl)) {
            if (items.isEmpty()) {
                Text(adm(if (data.items.isEmpty()) "plugins.empty" else "plugins.empty_filter"), color = c.textMuted, style = CoveType.label)
            } else {
                Column(Modifier.fillMaxWidth().clip(CoveShapes.md).border(1.dp, c.border, CoveShapes.md).background(c.card)) {
                    items.forEachIndexed { i, item ->
                        if (i > 0) HorizontalDivider(color = c.border)
                        PluginRow(
                            item, data.canInstall, busy = busy == item.id,
                            onSwitch = { on ->
                                if (PluginLogic.asksPassword(item, on)) toConfirm = item
                                else {
                                    busy = item.id
                                    error = null
                                    scope.launch {
                                        switch(item, on, null).fold({ switched(item, on) }, { error = pluginError(it) })
                                        busy = null
                                    }
                                }
                            },
                            onUpdate = {
                                run(item, adm("plugins.updated", "name" to item.name)) { api.marketplaceUpdate(item.id) }
                            },
                            onFile = { pick(item.id) },
                            onSettings = if (item.source == "marketplace") onOpenMarketplace else ({ openWeb() }),
                            onRemove = { toRemove = item }
                        )
                    }
                }
            }
        }
    }

    review?.let { r ->
        ReviewDialog(r, onDismiss = { review = null }, onDone = { message ->
            review = null
            toast(context, message)
            list.reload()
        })
    }
    toConfirm?.let { item ->
        StepUpDialog(
            title = adm("plugins.password_title"), description = adm("plugins.password_hint"), confirmLabel = adm("plugins.switch_on"),
            onDismiss = { toConfirm = null }
        ) { password, _ ->
            switch(item, true, password).onSuccess { switched(item, true) }
        }
    }
    toRemove?.let { item ->
        val message = when (item.source) {
            "plugin" -> "plugins.remove_plugin"
            "manual" -> "plugins.remove_pack"
            else -> "plugins.remove_bot"
        }
        CoveConfirmDialog(
            title = adm("plugins.remove_title", "name" to item.name), message = adm(message),
            confirmLabel = adm("plugins.menu.remove"), destructive = true,
            onConfirm = {
                toRemove = null
                run(item, adm("plugins.removed", "name" to item.name)) {
                    when (item.source) {
                        "plugin" -> api.removePlugin(item.id)
                        "package" -> api.removeBotPackage(item.id)
                        "manual" -> api.removeServerPack(item.id)
                        else -> api.marketplaceUninstall(item.id)
                    }
                }
            },
            onDismiss = { toRemove = null }
        )
    }
}

/** Underlined tabs with the marker that slides between them, as over the chat folders. */
@Composable
private fun FilterTabs(selected: PluginFilter, total: Int, onSelect: (PluginFilter) -> Unit) {
    val c = CoveTheme.extendedColors
    val state = rememberLazyListState()
    LazyRow(Modifier.fillMaxWidth().slidingMarker(state, selected.ordinal, MaterialTheme.colorScheme.primary), state = state) {
        itemsIndexed(PluginFilter.entries) { _, f ->
            val label = adm(f.labelKey) + if (f == PluginFilter.All) " $total" else ""
            Box(Modifier.heightIn(min = 40.dp).clickable { onSelect(f) }.padding(horizontal = Spacing.md), contentAlignment = Alignment.Center) {
                Text(label, color = if (f == selected) c.textPrimary else c.textMuted, style = CoveType.label, fontWeight = FontWeight.Medium, maxLines = 1)
            }
        }
    }
}

@Composable
private fun iconOf(item: PluginItem): ImageVector = when {
    item.source == "plugin" && listOf(item.parts.bot, item.parts.themes > 0, item.parts.stickers + item.parts.emoji > 0).count { it } != 1 -> CoveStyledIcons.Shapes
    item.parts.bot -> CoveStyledIcons.Bot
    item.parts.themes > 0 -> CoveStyledIcons.Palette
    else -> CoveStyledIcons.StickyNote
}

@Composable
private fun IconTile(icon: ImageVector) {
    Box(Modifier.size(40.dp).clip(CoveShapes.md).background(MaterialTheme.colorScheme.primary), contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(22.dp))
    }
}

@Composable
private fun PluginRow(
    item: PluginItem,
    canInstall: Boolean,
    busy: Boolean,
    onSwitch: (Boolean) -> Unit,
    onUpdate: () -> Unit,
    onFile: () -> Unit,
    onSettings: () -> Unit,
    onRemove: () -> Unit
) {
    var menu by remember { mutableStateOf(false) }
    Column {
        CoveListRow(
            title = item.name,
            subtitle = PluginLogic.subtitle(item),
            titleBadge = if (item.verified) ({ VerifiedBadgeIcon(size = 14.dp) }) else null,
            contentPadding = PaddingValues(start = Spacing.md, end = Spacing.xs, top = Spacing.sm, bottom = Spacing.sm),
            fullBleed = true,
            leading = { IconTile(iconOf(item)) },
            trailing = {
                CoveSwitch(item.enabled, onSwitch, enabled = !busy && PluginLogic.canToggle(item, canInstall))
                if (canInstall) Box {
                    CoveIconButton(CoveStyledIcons.MoreVertical, adm("plugins.menu.more"), { menu = true }, enabled = !busy)
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        @Composable
                        fun entry(key: String, icon: ImageVector, action: () -> Unit) = DropdownMenuItem(
                            text = { Text(adm(key)) }, leadingIcon = { Icon(icon, null, modifier = Modifier.size(18.dp)) },
                            onClick = { menu = false; action() }
                        )
                        if (item.source == "marketplace") entry("plugins.menu.settings", CoveStyledIcons.Settings, onSettings)
                        else if (item.parts.bot) entry("plugins.menu.web", CoveStyledIcons.Settings, onSettings)
                        if (item.source == "plugin") entry("plugins.menu.file", CoveStyledIcons.Repeat, onFile)
                        entry("plugins.menu.remove", CoveStyledIcons.Trash, onRemove)
                    }
                }
            }
        )
        // Under the row, not beside the switch: a phone has no room for all three.
        if (canInstall && item.updateAvailable) {
            CoveButton(
                adm("plugins.update"), onUpdate, Modifier.padding(start = 64.dp, bottom = Spacing.sm),
                variant = ButtonVariant.Outline, size = ButtonSize.Sm, enabled = !busy
            )
        }
    }
}

// ── Review before adding or updating ────────────────────────────────────────

@Composable
private fun ReviewDialog(review: Review, onDismiss: () -> Unit, onDone: (String) -> Unit) {
    val api = CoveApp.instance.apiClient
    val c = CoveTheme.extendedColors
    val scope = rememberCoroutineScope()
    val found = review.inspection
    val action = PluginLogic.action(found, review.target)
    val update = action == PluginAction.Update
    val fields = remember { PluginLogic.shownSettings(found) }
    val draft = remember { mutableStateMapOf<String, String>().apply { putAll(MarketplaceLogic.initialDraft(fields.map { it.field() })) } }
    var username by remember { mutableStateOf(found.contents.bot?.username.orEmpty()) }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var missing by remember { mutableStateOf<String?>(null) }
    // Accounts made by single sign-on have no password and confirm on the website instead.
    var step by remember { mutableStateOf(PasswordStep.Ask) }
    var recheck by remember { mutableStateOf(0) }
    LaunchedEffect(recheck) {
        if (found.needsPassword) api.getSecurity().onSuccess { step = passwordStep(it.hasPassword, it.confirmed) }
    }
    val proven = !found.needsPassword || step == PasswordStep.Confirmed || (step == PasswordStep.Ask && password.isNotEmpty())

    fun submit() {
        missing = MarketplaceLogic.missingRequired(fields.filterNot { it.secret && it.hasValue }.map { it.field() }, draft)?.key
        if (missing != null) return
        busy = true
        error = null
        scope.launch {
            val typed = if (found.needsPassword && step == PasswordStep.Ask) password else ""
            api.installPlugin(review.bytes, PluginLogic.approval(found, action, draft, typed, username), if (update) found.id else null).fold(
                { onDone(adm(if (update) "plugins.updated" else "plugins.added", "name" to found.name)) },
                {
                    if (it.message == "security.errors.confirm_required") {
                        error = signInError(it.message)
                        recheck++
                    } else {
                        val problem = (it as? ApiException)?.configProblem()
                        error = if (problem != null) adm("admin.marketplace.config_invalid", "field" to problem.first, "reason" to problem.second) else pluginError(it)
                    }
                    busy = false
                }
            )
        }
    }

    CoveDialog(
        onDismiss = { if (!busy) onDismiss() },
        title = adm(if (review.target != null || update) "plugins.update_title" else "plugins.add_title", "name" to found.name),
        size = DialogSize.Md,
        footer = {
            CoveButton("Cancel", onDismiss, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = !busy)
            CoveButton(
                adm(if (update) "plugins.confirm_update" else "plugins.confirm_add"), ::submit, size = ButtonSize.Sm,
                loading = busy, enabled = proven && !PluginLogic.blocked(found, action)
            )
        }
    ) {
        Column(
            Modifier.heightIn(max = 480.dp).verticalScroll(rememberScrollState()).padding(Spacing.lg),
            verticalArrangement = Arrangement.spacedBy(Spacing.md)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                Text(
                    found.existing?.takeIf { update }?.let { adm("plugins.from_to", "from" to it.version, "version" to found.version, "author" to found.author) }
                        ?: adm("plugins.by", "version" to found.version, "author" to found.author),
                    color = c.textMuted, style = CoveType.label, modifier = Modifier.weight(1f, fill = false)
                )
                if (found.verified) VerifiedBadgeIcon(size = 14.dp)
            }
            val notice = when (action) {
                PluginAction.OtherPlugin -> adm("plugins.errors.other_plugin")
                PluginAction.SameVersion -> adm("plugins.already")
                PluginAction.Older -> adm("plugins.older", "version" to found.existing?.version.orEmpty())
                else -> null
            }
            notice?.let { ErrorBanner(it) }
            if (found.blocked.isNotEmpty()) ErrorBanner(PluginLogic.blockedText(found.blocked))
            if (found.conflicts.isNotEmpty()) {
                ErrorBanner(
                    adm("plugins.conflicts") + "\n" + found.conflicts.joinToString("\n") { adm("plugins.conflict.${it.kind}", "name" to it.name) }
                )
            }
            if (found.description.isNotBlank()) Text(found.description, color = c.textPrimary, style = CoveType.label, fontWeight = FontWeight.Normal)

            Contents(found, update)

            if (found.contents.bot != null) Permissions(found, update)

            if (!found.signed) {
                Row(
                    Modifier.fillMaxWidth().clip(CoveShapes.md).background(c.card).border(1.dp, c.border, CoveShapes.md).padding(Spacing.md),
                    horizontalArrangement = Arrangement.spacedBy(Spacing.sm), verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(CoveStyledIcons.Warning, null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(20.dp))
                    Text(
                        adm(if (found.signaturePresent) "admin.bot_packages.signature_unchecked" else "plugins.unsigned"),
                        color = c.textPrimary, style = CoveType.label, modifier = Modifier.weight(1f)
                    )
                }
            }

            if (action == PluginAction.Install && found.contents.bot != null) {
                FormField(adm("admin.bot_packages.username"), hint = adm("admin.bot_packages.username_hint")) {
                    CoveTextField(username, { username = it }, enabled = !busy, keyboardOptions = KeyboardOptions(autoCorrectEnabled = false))
                }
            }
            if (fields.isNotEmpty()) {
                Text(adm("plugins.settings"), color = c.textPrimary, style = CoveType.body, fontWeight = FontWeight.SemiBold)
                var channels by remember { mutableStateOf(emptyList<com.cove.chat.data.model.Channel>()) }
                LaunchedEffect(Unit) {
                    if (fields.any { it.type == "channel" }) api.getChannels().onSuccess { all -> channels = all.filter { !it.isDirectMessage && !it.isSaved } }
                }
                fields.forEach { f ->
                    MarketFieldEditor(
                        f.field(), null, draft[f.key].orEmpty(), channels, !busy,
                        if (missing == f.key) adm("admin.marketplace.reasons.required") else null,
                        secret = f.secret, hasValue = f.hasValue
                    ) {
                        draft[f.key] = it
                        if (missing == f.key) missing = null
                    }
                }
            }
            if (found.needsPassword) {
                when (step) {
                    PasswordStep.Ask -> FormField(adm("admin.step_up.password"), required = true, hint = adm("plugins.password_hint")) {
                        CoveTextField(password, { password = it }, password = true, enabled = !busy, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false))
                    }
                    PasswordStep.Confirmed -> Text("Confirmed it's you", color = c.textPrimary, style = CoveType.label)
                    PasswordStep.Website -> ConfirmWithoutPassword { recheck++ }
                }
            }
            error?.let { ErrorBanner(it) }
        }
    }
}

@Composable
private fun PartRow(icon: ImageVector, title: String, detail: String) {
    val c = CoveTheme.extendedColors
    Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
        Icon(icon, null, tint = c.textMuted, modifier = Modifier.size(20.dp))
        Column(Modifier.weight(1f)) {
            Text(title, color = c.textPrimary, style = CoveType.label, fontWeight = FontWeight.SemiBold)
            if (detail.isNotEmpty()) Text(detail, color = c.textMuted, style = CoveType.caption, fontWeight = FontWeight.Normal)
        }
    }
}

/** What is inside, the bot with its code first. */
@Composable
private fun Contents(found: PluginInspection, update: Boolean) {
    val c = CoveTheme.extendedColors
    val inside = found.contents
    Text(adm(if (update) "plugins.after_update" else "plugins.adds"), color = c.textMuted, style = CoveType.label, fontWeight = FontWeight.SemiBold)
    inside.bot?.let { PartRow(CoveStyledIcons.Bot, adm(if (it.hasCode) "plugins.bot_code" else "plugins.bot_rules"), it.name) }
    if (inside.themes.isNotEmpty()) {
        val names = inside.themes.joinToString(", ") { it.name[AppLanguage.code] ?: it.name["en"] ?: it.id }
        val title = if (inside.themes.size == 1) adm("plugins.part.theme") else adm("plugins.part.themes", "count" to inside.themes.size.toString())
        PartRow(CoveStyledIcons.Palette, title, "$names. ${adm("plugins.theme_hint")}")
    }
    val stickers = inside.stickers.sumOf { it.items }
    if (stickers > 0 || inside.emoji.isNotEmpty()) {
        val title = listOfNotNull(
            if (stickers > 0) adm("plugins.part.stickers", "count" to stickers.toString()) else null,
            if (inside.emoji.isNotEmpty()) adm("plugins.part.emoji", "count" to inside.emoji.size.toString()) else null
        ).joinToString(", ")
        PartRow(CoveStyledIcons.StickyNote, title, adm("plugins.everyone"))
    }
}

private fun permissionLines(p: PluginPermissions): List<String> = buildList {
    p.events.forEach { add(adm("admin.bot_packages.perm.event.$it")) }
    p.actions.forEach { add(adm("admin.bot_packages.perm.action.$it")) }
    p.networkAllow.forEach {
        if (it.startsWith("*.")) add(adm("admin.bot_packages.perm.network_wildcard", "host" to it.removePrefix("*.")))
        else add(adm("admin.bot_packages.perm.network", "host" to it))
    }
    if (p.storageKb > 0) add(adm("admin.bot_packages.perm.storage", "size" to formatBytes(p.storageKb * 1024L)))
}

@Composable
private fun Permissions(found: PluginInspection, update: Boolean) {
    val c = CoveTheme.extendedColors
    val shown = PluginLogic.shownPermissions(found)
    if (PluginLogic.isEmpty(shown)) {
        Text(adm(if (update) "plugins.no_new" else "admin.bot_packages.perm.none"), color = c.textMuted, style = CoveType.label)
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(Spacing.xs)) {
        Text(adm(if (update) "plugins.new_permissions" else "plugins.permissions"), color = c.textPrimary, style = CoveType.label, fontWeight = FontWeight.SemiBold)
        permissionLines(shown).forEach { line ->
            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                Icon(CoveStyledIcons.Check, null, tint = c.textMuted, modifier = Modifier.size(16.dp))
                Text(line, color = c.textPrimary, style = CoveType.label, fontWeight = FontWeight.Normal, modifier = Modifier.weight(1f))
            }
        }
        if ("messages" in shown.events || "mentions" in shown.events) {
            Text(adm("admin.bot_packages.perm.reads_warning"), color = c.textMuted, style = CoveType.caption)
        }
    }
}
