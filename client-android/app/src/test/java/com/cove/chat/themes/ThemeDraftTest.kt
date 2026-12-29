package com.cove.chat.themes

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ThemeDraftTest {
    private fun draft() = ThemeDraft.from(BuiltinThemes.byId(BuiltinThemes.DEFAULT_ID)!!, emptyMap(), asCopy = true, random = 0.5)

    @Test
    fun aCopyOfABuiltInCanBeSaved() {
        val d = draft()
        assertTrue(d.errors().toString(), d.errors().isEmpty())
        assertTrue(d.id != BuiltinThemes.DEFAULT_ID)
    }

    @Test
    fun theFileReadsBackWithEveryBackgroundSetting() {
        val d = draft().copy(
            background = ChatBackground.Gradient("220 10% 46%", "220 10% 54%", 160, listOf("220 10% 50%"))
        )
        val read = CoveThemeParser.parse(d.build()) as ThemeParseResult.Ok
        assertEquals(d.background, read.theme.chat?.background)
    }

    @Test
    fun imageSettingsSurviveTheRoundTrip() {
        val bg = ChatBackground.Image("assets/background.png", 1f, 4f, ImageFit.Cover, 0.35f, ImagePosition(0, 100), true)
        val json = CoveThemeParser.toJson(draft().toTheme().copy(chat = ThemeChat(bg)))
        val asset = ThemeAsset("image/png", ByteArray(8), 1, 1)
        val result = CoveThemeParser.validateJson(json, mapOf(bg.asset to asset)) as CoveThemeParser.ValidateResult.Ok
        assertEquals(bg, result.theme.chat?.background)
        assertTrue(result.warnings.none { it.code == "unknown_key" })
    }

    @Test
    fun unreadableTextBlocksSavingUntilFixed() {
        val d = draft()
        val broken = d.setToken(false, "foreground", d.tokens.getValue("background"))
        assertTrue(broken.errors().any { it.code == "low_contrast" })
        assertTrue(ThemeDraft.contrastIssues(broken.tokens).any { it.blocking && it.foreground == "foreground" })
        assertTrue(broken.replaceTokens(false, ThemeDraft.autoFix(broken.tokens)).errors().isEmpty())
    }

    @Test
    fun aPastedNonColourChangesNothing() {
        val d = draft()
        assertEquals(d, d.setToken(false, "primary", "url(x)"))
        assertNull(d.removeLightVariant().light)
    }

    @Test
    fun everyColourHasAGroupAndAName() {
        val grouped = ThemeDraft.GROUPS.flatMap { it.tokens }
        assertEquals(grouped.size, grouped.toSet().size)
        assertTrue(ThemeDraft.LABELS.keys.containsAll(grouped))
    }

    @Test
    fun idsFollowTheFormat() {
        assertTrue(ThemeDraft.newId("My Theme!", 0.0).matches(Regex("my-theme-0000")))
        assertTrue(ThemeDraft.newId("تم", 0.0).startsWith("theme-"))
    }
}
