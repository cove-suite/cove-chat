package com.cove.chat.ui.screens

import com.cove.chat.data.model.PluginExisting
import com.cove.chat.data.model.PluginInspection
import com.cove.chat.data.model.PluginItem
import com.cove.chat.data.model.PluginList
import com.cove.chat.data.model.PluginParts
import com.cove.chat.data.model.PluginPermissions
import com.cove.chat.data.remote.ApiErrors
import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.PluginsEn
import com.cove.chat.ui.components.Translations
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PluginLogicTest {
    private val json = Json { ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true }

    @After fun resetLanguage() {
        AppLanguage.code = "en"
    }

    private val inspection = json.decodeFromString<PluginInspection>(
        """{"sha256":"abc","id":"dev.example.hello","name":"Hello","version":"1.1.0","author":"Cove","signed":false,
        "contents":{"bot":{"name":"Hello","has_code":true,"username":"hello_bot","limits":{}},"themes":[{"id":"dusk","name":{"en":"Dusk"},"base":"dark"}],
        "stickers":[{"id":"hello","name":"Hello","items":2}],"emoji":["hello_wave"]},
        "permissions":{"events":["messages"],"actions":["send_message","react"],"network_allow":["*.example.dev"],"storage_kb":64},
        "settings":[{"key":"greeting","type":"string","label":"Greeting","default":"Hi","secret":false,"has_value":false},
        {"key":"token","type":"string","label":"Token","required":true,"secret":true,"has_value":false}],
        "conflicts":[],"needs_password":true}"""
    )
    private val update = inspection.copy(
        existing = PluginExisting(
            version = "1.0.0", isUpdate = true,
            permissionDiff = PluginPermissions(actions = listOf("react")), newSettings = listOf("token")
        )
    )

    @Test fun readsTheListAsTheServerSendsIt() {
        val list = json.decodeFromString<PluginList>(
            """{"can_install":false,"items":[{"id":"x","source":"plugin","name":"Harbor","version":"1.2.0","verified":true,"enabled":true,
            "parts":{"bot":true,"themes":1,"stickers":2,"emoji":6},"update_available":false,"needs_password":true}]}"""
        )
        assertFalse(list.canInstall)
        val item = list.items.single()
        assertEquals(PluginParts(true, 1, 2, 6), item.parts)
        assertTrue(item.needsPassword)
        assertEquals("Bot, 1 theme, 2 sticker packs, 6 emoji. Version 1.2.0", PluginLogic.subtitle(item))
        assertEquals("Sticker pack made here", PluginLogic.subtitle(PluginItem("p", "manual", parts = PluginParts(stickers = 1))))
    }

    @Test fun filtersByWhatAnEntryHolds() {
        val bot = PluginItem("a", parts = PluginParts(bot = true))
        val theme = PluginItem("b", parts = PluginParts(themes = 1))
        val emoji = PluginItem("c", parts = PluginParts(emoji = 1))
        val all = listOf(bot, theme, emoji)
        assertEquals(all, PluginLogic.filter(all, PluginFilter.All))
        assertEquals(listOf(bot), PluginLogic.filter(all, PluginFilter.Bots))
        assertEquals(listOf(theme), PluginLogic.filter(all, PluginFilter.Themes))
        assertEquals(listOf(emoji), PluginLogic.filter(all, PluginFilter.Packs))
    }

    @Test fun moderatorsOnlySwitchOff() {
        val on = PluginItem("a", "plugin", enabled = true, needsPassword = true)
        val off = on.copy(enabled = false)
        assertTrue(PluginLogic.canToggle(on, canInstall = false))
        assertFalse(PluginLogic.canToggle(off, canInstall = false))
        assertTrue(PluginLogic.canToggle(off, canInstall = true))
        assertFalse(PluginLogic.canToggle(on.copy(source = "marketplace"), canInstall = false))
        assertTrue(PluginLogic.asksPassword(off, on = true))
        assertFalse(PluginLogic.asksPassword(on, on = false))
    }

    @Test fun knowsAnUpdateFromANewPlugin() {
        assertEquals(PluginAction.Install, PluginLogic.action(inspection, null))
        assertEquals(PluginAction.Update, PluginLogic.action(update, null))
        assertEquals(PluginAction.Update, PluginLogic.action(update, "dev.example.hello"))
        assertEquals(PluginAction.OtherPlugin, PluginLogic.action(update, "another"))
        val same = update.copy(existing = update.existing!!.copy(isUpdate = false, sameVersion = true))
        assertEquals(PluginAction.SameVersion, PluginLogic.action(same, null))
        val older = update.copy(existing = update.existing!!.copy(isUpdate = false))
        assertEquals(PluginAction.Older, PluginLogic.action(older, null))
        assertTrue(PluginLogic.blocked(older, PluginAction.Older))
        assertTrue(PluginLogic.blocked(inspection.copy(blocked = "code_disabled"), PluginAction.Install))
        assertFalse(PluginLogic.blocked(update.copy(blocked = "code_disabled"), PluginAction.Update))
    }

    @Test fun anUpdateShowsOnlyWhatIsNew() {
        assertEquals(inspection.permissions, PluginLogic.shownPermissions(inspection))
        assertEquals(listOf("react"), PluginLogic.shownPermissions(update).actions)
        assertTrue(PluginLogic.shownPermissions(update).events.isEmpty())
        assertFalse(PluginLogic.isEmpty(PluginLogic.shownPermissions(update)))
        assertTrue(PluginLogic.isEmpty(PluginPermissions()))
        assertEquals(listOf("greeting", "token"), PluginLogic.shownSettings(inspection).map { it.key })
        assertEquals(listOf("token"), PluginLogic.shownSettings(update).map { it.key })
    }

    @Test fun approvesExactlyWhatTheBotAsksFor() {
        val draft = mapOf("greeting" to "Hi", "token" to " t0 ")
        val fresh = PluginLogic.approval(inspection, PluginAction.Install, draft, "", "hello_bot")
        assertEquals("abc", fresh.sha256)
        assertEquals(inspection.permissions, fresh.permissions)
        assertEquals(setOf("greeting", "token"), fresh.settings!!.keys)
        assertNull(fresh.password)
        assertNull(fresh.username)
        assertEquals("helper", PluginLogic.approval(inspection, PluginAction.Install, draft, "pw", " helper ").username)
        val next = PluginLogic.approval(update, PluginAction.Update, draft, "pw", "helper")
        assertEquals(update.permissions, next.permissions)
        assertEquals(mapOf("token" to JsonPrimitive("t0")), next.settings)
        assertEquals("pw", next.password)
        assertNull(next.username)
    }

    @Test fun saysWhyTheServerRefused() {
        fun details(vararg pairs: Pair<String, String>) = JsonObject(pairs.associate { it.first to JsonPrimitive(it.second) })
        assertEquals(
            "A name this plugin needs is already taken: wave",
            PluginLogic.errorText("plugins.errors.conflict", details("name" to "wave"))
        )
        assertEquals(
            "This plugin needs server version 0.13.0 or newer.",
            PluginLogic.errorText("plugins.errors.server_too_old", details("min_server_version" to "0.13.0"))
        )
        assertEquals(
            "That plugin is missing a file it needs. (packs/a.png)",
            PluginLogic.errorText("plugins.errors.package_missing_file", details("detail" to "packs/a.png"))
        )
        assertEquals("The package's code cannot be run here.", PluginLogic.errorText("admin.errors.bot_package_wasm_invalid", null))
    }

    @Test fun anyScreenExplainsThatAPluginOwnsSomething() {
        val text = ApiErrors.localize("plugins.errors.owned") { it }
        assertTrue(text, text.startsWith("This belongs to a plugin."))
    }

    @Test fun everyPluginStringIsTranslated() {
        for ((name, table) in listOf("fa" to Translations.fa, "ar" to Translations.ar, "ru" to Translations.ru, "tr" to Translations.tr)) {
            val missing = PluginsEn.values.filter { it !in table }
            assertTrue("$name is missing: $missing", missing.isEmpty())
        }
        val placeholder = Regex("\\{[a-z]+\\}")
        for (table in listOf(Translations.fa, Translations.ar, Translations.ru, Translations.tr)) {
            for (english in PluginsEn.values) {
                assertEquals(english, placeholder.findAll(english).map { it.value }.toSet(), placeholder.findAll(table.getValue(english)).map { it.value }.toSet())
            }
        }
    }
}
