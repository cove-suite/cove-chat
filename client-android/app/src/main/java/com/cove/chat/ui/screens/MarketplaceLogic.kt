package com.cove.chat.ui.screens

import com.cove.chat.data.linkOrigin
import com.cove.chat.data.model.MarketField
import com.cove.chat.data.model.MarketItem
import com.cove.chat.data.model.MarketTranslation
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull

/*
 * Pure logic of the Bot Marketplace screen. Mirrors client-web `domains/admin/utils/marketplace.ts`, so both clients
 * localize, filter and build the settings request the same way.
 */
object MarketplaceLogic {
    /** The catalog's own text is English; the other languages are looked up by code (`fa`, `ar`, `ru`, `tr`). */
    fun translation(translations: Map<String, MarketTranslation>, language: String): MarketTranslation? =
        translations[language.lowercase().substringBefore('-')]

    class Text(val name: String, val short: String, val long: String)

    fun text(item: MarketItem, language: String): Text {
        val tr = translation(item.translations, language)
        return Text(
            name = tr?.name?.ifBlank { null } ?: item.name,
            short = tr?.short?.ifBlank { null } ?: item.short,
            long = tr?.long?.ifBlank { null } ?: item.long
        )
    }

    fun fieldLabel(f: MarketField, tr: MarketTranslation?): String = tr?.config?.get(f.key)?.ifBlank { null } ?: f.label
    fun fieldHelp(f: MarketField, tr: MarketTranslation?): String = tr?.config?.get("${f.key}.help")?.ifBlank { null } ?: f.help
    fun optionLabel(f: MarketField, value: String, tr: MarketTranslation?): String =
        tr?.config?.get("${f.key}.$value")?.ifBlank { null } ?: f.options.firstOrNull { it.value == value }?.label ?: value

    /** Search text (name, short description, author, category) and category filter; the catalog's order is kept. */
    fun filter(items: List<MarketItem>, query: String, category: String, language: String): List<MarketItem> {
        val q = query.trim().lowercase()
        return items.filter { item ->
            (category == "all" || item.category == category) && (q.isEmpty() || text(item, language).let { t ->
                listOf(t.name, t.short, item.name, item.username, item.author, item.category).any { it.lowercase().contains(q) }
            })
        }
    }

    private fun JsonElement.asText(): String = if (this is JsonNull) "" else (this as? JsonPrimitive)?.contentOrNull.orEmpty()

    /** The form's starting values: the saved config when configuring, else each setting's default. Switches hold "true"/"false". */
    fun initialDraft(fields: List<MarketField>, current: Map<String, JsonElement>? = null): Map<String, String> =
        fields.associate { f ->
            val v = if (current != null && current.containsKey(f.key)) current[f.key] else f.defaultValue
            f.key to if (f.type == "bool") ((v as? JsonPrimitive)?.booleanOrNull == true).toString() else v?.asText().orEmpty()
        }

    /**
     * The request's config. When installing, empty fields are left out so the server applies the default; when
     * configuring they are sent too (an emptied optional text clears the setting).
     */
    fun buildConfig(fields: List<MarketField>, draft: Map<String, String>, configuring: Boolean): Map<String, JsonElement> {
        val out = LinkedHashMap<String, JsonElement>()
        for (f in fields) {
            val raw = draft[f.key].orEmpty()
            if (f.type == "bool") { out[f.key] = JsonPrimitive(raw == "true"); continue }
            val v = if (f.type == "text") raw else raw.trim()
            if (v.isEmpty()) {
                if (configuring && f.type != "number" && !f.required) out[f.key] = JsonPrimitive("")
                continue
            }
            out[f.key] = if (f.type == "number") (v.toDoubleOrNull()?.let { JsonPrimitive(it.numberValue()) } ?: JsonPrimitive(v)) else JsonPrimitive(v)
        }
        return out
    }

    /** Whole numbers are sent as integers, not 3.0. */
    private fun Double.numberValue(): Number = if (this == Math.floor(this) && !isInfinite() && Math.abs(this) < 1e15) toLong() else this

    /** The first required field that is still empty, so the form can say so before asking the server. */
    fun missingRequired(fields: List<MarketField>, draft: Map<String, String>): MarketField? =
        fields.firstOrNull { it.required && it.type != "bool" && draft[it.key].orEmpty().isBlank() }

    /** An entry that is connected from the app's own address instead of installed. */
    fun isApp(item: MarketItem): Boolean = item.kind == "app" && item.connectPath.isNotEmpty()

    /**
     * The page that starts connecting the app at [typed] (`host` or `host:port`, with or without `https://`; no path,
     * no user info; http only for localhost), telling it which Cove server ([server]) to connect to.
     */
    fun connectAddress(typed: String, connectPath: String, server: String): AppAddress {
        val text = typed.trim()
        if (text.isEmpty()) return AppAddress.Problem("address_required")
        val scheme = if ("://" in text) text.substringBefore("://").lowercase() else "https"
        val authority = (if ("://" in text) text.substringAfter("://") else text).removeSuffix("/")
        val origin = (if (scheme == "http" || scheme == "https") linkOrigin("$scheme://$authority") else null)
            ?: return AppAddress.Problem("bad_address")
        if (scheme == "http" && origin.substringAfter("://").substringBefore(':') != "localhost") return AppAddress.Problem("needs_https")
        val safePath = CONNECT_PATH.matches(connectPath) && ".." !in connectPath && "//" !in connectPath
        val cove = linkOrigin(server.trim().trimEnd('/'))
        if (!safePath || cove == null) return AppAddress.Problem("bad_address")
        return AppAddress.Open("$origin$connectPath?server=${java.net.URLEncoder.encode(cove, "UTF-8")}")
    }

    private val CONNECT_PATH = Regex("/[A-Za-z0-9/_.-]{0,199}")
}

sealed interface AppAddress {
    data class Open(val url: String) : AppAddress
    /** [reason] names the text `admin.marketplace.app_<reason>`. */
    data class Problem(val reason: String) : AppAddress
}
