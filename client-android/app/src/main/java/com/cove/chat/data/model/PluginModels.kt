package com.cove.chat.data.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

/** How many of each thing one entry of the plugin list holds; [stickers] counts packs. */
@Serializable
data class PluginParts(val bot: Boolean = false, val themes: Int = 0, val stickers: Int = 0, val emoji: Int = 0)

/** One thing installed on the server. [source] is plugin, package, marketplace or manual. */
@Serializable
data class PluginItem(
    val id: String,
    val source: String = "",
    val name: String = "",
    val version: String = "",
    val author: String = "",
    val signed: Boolean = false,
    val verified: Boolean = false,
    val enabled: Boolean = false,
    val parts: PluginParts = PluginParts(),
    @SerialName("update_available") val updateAvailable: Boolean = false,
    @SerialName("needs_password") val needsPassword: Boolean = false
)

@Serializable
data class PluginList(@SerialName("can_install") val canInstall: Boolean = false, val items: List<PluginItem> = emptyList())

@Serializable
data class PluginPermissions(
    val events: List<String> = emptyList(),
    val actions: List<String> = emptyList(),
    @SerialName("network_allow") val networkAllow: List<String> = emptyList(),
    @SerialName("storage_kb") val storageKb: Int = 0
)

/** A setting of the plugin's bot: a marketplace field that may be sealed on the server. */
@Serializable
data class PluginSetting(
    val key: String,
    val type: String = "string",
    val label: String = "",
    val help: String = "",
    @SerialName("default") val defaultValue: JsonElement? = null,
    val required: Boolean = false,
    val options: List<MarketOption> = emptyList(),
    val secret: Boolean = false,
    @SerialName("has_value") val hasValue: Boolean = false
) {
    fun field(): MarketField = MarketField(key = key, type = type, label = label, help = help, defaultValue = defaultValue, required = required, options = options)
}

@Serializable
data class PluginBot(
    val name: String = "",
    val kind: String = "",
    @SerialName("has_code") val hasCode: Boolean = false,
    val username: String = ""
)

@Serializable
data class PluginThemeInfo(val id: String, val name: Map<String, String> = emptyMap())

@Serializable
data class PluginPackInfo(val id: String, val name: String = "", val items: Int = 0)

@Serializable
data class PluginContents(
    val bot: PluginBot? = null,
    val themes: List<PluginThemeInfo> = emptyList(),
    val stickers: List<PluginPackInfo> = emptyList(),
    val emoji: List<String> = emptyList()
)

@Serializable
data class PluginConflict(val kind: String = "", val name: String = "")

/** Present when the plugin is installed already, so the file is an update (or not newer). */
@Serializable
data class PluginExisting(
    val version: String = "",
    @SerialName("is_update") val isUpdate: Boolean = false,
    @SerialName("same_version") val sameVersion: Boolean = false,
    @SerialName("permission_diff") val permissionDiff: PluginPermissions = PluginPermissions(),
    @SerialName("new_settings") val newSettings: List<String> = emptyList()
)

@Serializable
data class PluginInspection(
    val sha256: String,
    val id: String,
    val name: String = "",
    val version: String = "",
    val description: String = "",
    val author: String = "",
    val signed: Boolean = false,
    val verified: Boolean = false,
    @SerialName("signature_present") val signaturePresent: Boolean = false,
    val contents: PluginContents = PluginContents(),
    val permissions: PluginPermissions = PluginPermissions(),
    val settings: List<PluginSetting> = emptyList(),
    val conflicts: List<PluginConflict> = emptyList(),
    @SerialName("needs_password") val needsPassword: Boolean = false,
    /** uploads_disabled, code_disabled or limit_reached; empty when nothing stops it. */
    val blocked: String = "",
    val existing: PluginExisting? = null
)

/** What the admin approved, sent with the file. */
@Serializable
data class PluginApproval(
    val sha256: String,
    val permissions: PluginPermissions,
    val settings: Map<String, JsonElement>? = null,
    val password: String? = null,
    val username: String? = null
)

@Serializable
data class SwitchRequest(val enabled: Boolean, val password: String? = null)

@Serializable
data class ServerTheme(val id: String, val sha256: String, @SerialName("plugin_name") val pluginName: String = "")

@Serializable
data class ServerThemeList(val items: List<ServerTheme> = emptyList())
