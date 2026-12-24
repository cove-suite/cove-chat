package com.cove.chat.ui.screens

import com.cove.chat.data.model.PluginApproval
import com.cove.chat.data.model.PluginInspection
import com.cove.chat.data.model.PluginItem
import com.cove.chat.data.model.PluginPermissions
import com.cove.chat.data.model.PluginSetting
import com.cove.chat.ui.components.adm
import com.cove.chat.ui.components.adminError
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** The tabs over the plugin list. */
enum class PluginFilter(val labelKey: String) {
    All("plugins.filter.all"),
    Bots("plugins.filter.bots"),
    Themes("plugins.filter.themes"),
    Packs("plugins.filter.packs")
}

/** What the file in the review dialog would do. */
enum class PluginAction { Install, Update, SameVersion, Older, OtherPlugin }

/** What the plugin page decides, apart from drawing it. */
object PluginLogic {
    /** The server's limit on a packed plugin file. */
    const val MAX_BYTES = 48 * 1024 * 1024

    fun filter(items: List<PluginItem>, filter: PluginFilter): List<PluginItem> = when (filter) {
        PluginFilter.All -> items
        PluginFilter.Bots -> items.filter { it.parts.bot }
        PluginFilter.Themes -> items.filter { it.parts.themes > 0 }
        PluginFilter.Packs -> items.filter { it.parts.stickers > 0 || it.parts.emoji > 0 }
    }

    /** "Bot, 1 theme, 2 sticker packs. Version 1.2.0"; the other sources say where they came from. */
    fun subtitle(item: PluginItem): String {
        val p = item.parts
        fun count(one: String?, many: String, n: Int) = if (n == 1 && one != null) adm(one) else adm(many, "count" to n.toString())
        val what = when (item.source) {
            "package", "marketplace", "manual" -> adm("plugins.source.${item.source}")
            else -> listOfNotNull(
                adm("plugins.part.bot").takeIf { p.bot },
                if (p.themes > 0) count("plugins.part.theme", "plugins.part.themes", p.themes) else null,
                if (p.stickers > 0) count("plugins.part.pack", "plugins.part.packs", p.stickers) else null,
                if (p.emoji > 0) count(null, "plugins.part.emoji", p.emoji) else null
            ).joinToString(", ")
        }
        return if (item.version.isEmpty()) what else "$what. " + adm("plugins.version", "version" to item.version)
    }

    /**
     * Moderators may only switch off. Marketplace bots have no route a moderator may use, so their switch is for
     * admins.
     */
    fun canToggle(item: PluginItem, canInstall: Boolean): Boolean =
        canInstall || (item.enabled && item.source != "marketplace")

    /** Switching on a plugin or uploaded bot that has code asks for the password; switching off never does. */
    fun asksPassword(item: PluginItem, on: Boolean): Boolean = on && item.needsPassword

    /** [target] is the plugin whose "Update" was chosen, null when adding. */
    fun action(inspection: PluginInspection, target: String?): PluginAction {
        val old = inspection.existing
        return when {
            target != null && inspection.id != target -> PluginAction.OtherPlugin
            old == null -> PluginAction.Install
            old.isUpdate -> PluginAction.Update
            old.sameVersion -> PluginAction.SameVersion
            else -> PluginAction.Older
        }
    }

    /** The permissions the dialog lists: all of them for a new plugin, only the newly asked ones for an update. */
    fun shownPermissions(inspection: PluginInspection): PluginPermissions =
        inspection.existing?.permissionDiff ?: inspection.permissions

    fun isEmpty(p: PluginPermissions): Boolean =
        p.events.isEmpty() && p.actions.isEmpty() && p.networkAllow.isEmpty() && p.storageKb == 0

    /** The settings to ask for: all for a new plugin, only the ones the new version adds for an update. */
    fun shownSettings(inspection: PluginInspection): List<PluginSetting> {
        val old = inspection.existing ?: return inspection.settings
        return inspection.settings.filter { it.key in old.newSettings }
    }

    /** True while the dialog's button may not be pressed, apart from the password. */
    fun blocked(inspection: PluginInspection, action: PluginAction): Boolean = when {
        action != PluginAction.Install && action != PluginAction.Update -> true
        inspection.conflicts.isNotEmpty() -> true
        // An update that leaves the bot alone goes through even with uploads off; the server decides.
        else -> action == PluginAction.Install && inspection.blocked.isNotEmpty()
    }

    fun approval(inspection: PluginInspection, action: PluginAction, draft: Map<String, String>, password: String, username: String): PluginApproval {
        val settings = MarketplaceLogic.buildConfig(shownSettings(inspection).map { it.field() }, draft, configuring = false)
        val name = username.trim()
        return PluginApproval(
            sha256 = inspection.sha256,
            permissions = inspection.permissions,
            settings = settings.ifEmpty { null },
            password = password.ifEmpty { null },
            username = name.takeIf { action == PluginAction.Install && it.isNotEmpty() && it != inspection.contents.bot?.username }
        )
    }

    fun blockedText(blocked: String): String = when (blocked) {
        "uploads_disabled" -> adm("admin.errors.bot_uploads_disabled")
        else -> adm("admin.bot_packages.blocked.$blocked")
    }

    /** A refusal in the app language; [details] fill in the taken name or the server version needed. */
    fun errorText(raw: String?, details: JsonObject?): String {
        fun detail(key: String) = (details?.get(key) as? JsonPrimitive)?.contentOrNull.orEmpty()
        return when (raw) {
            "plugins.errors.conflict" -> adm(raw, "name" to detail("name"))
            "plugins.errors.server_too_old" -> adm(raw, "version" to detail("min_server_version"))
            else -> {
                val text = adminError(raw)
                val more = detail("detail")
                if (raw?.startsWith("plugins.errors.package_") == true && more.isNotEmpty()) "$text ($more)" else text
            }
        }
    }
}
