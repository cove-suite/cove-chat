package com.cove.chat.ui.components

import com.cove.chat.sos.SosLogic
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Every SOS string exists in all four languages, keeps its {slots}, and reads in the right order in right-to-left text. */
class SosStringsTest {
    private val tables = listOf("fa" to SosFa, "ar" to SosAr, "ru" to SosRu, "tr" to SosTr)
    private val slot = Regex("\\{[a-z]+\\}")

    @After fun reset() { AppLanguage.code = "en" }

    @Test fun everyLanguageHasEveryKey() {
        val keys = SosRu.keys
        tables.forEach { (lang, table) ->
            assertEquals("$lang is missing keys", emptySet<String>(), keys - table.keys)
            assertEquals("$lang has extra keys", emptySet<String>(), table.keys - keys)
            table.forEach { (k, v) -> assertTrue("$lang \"$k\" is blank", v.isNotBlank()) }
        }
    }

    @Test fun everyTranslationKeepsItsSlots() {
        tables.forEach { (lang, table) ->
            table.forEach { (k, v) ->
                assertEquals("$lang \"$k\" changes its slots", slot.findAll(k).map { it.value }.toSortedSet(), slot.findAll(v).map { it.value }.toSortedSet())
            }
        }
    }

    @Test fun theBarAndHoldScreenAreNotEnglishInPersianOrArabic() {
        listOf("fa", "ar").forEach { lang ->
            AppLanguage.code = lang
            listOf(
                "SOS is on", "I'm safe", "+1 hour", "Sent by mistake", "Sharing your live location with {names}", "Hold to send", "Let go to stop.",
                "Press and hold for 2 seconds. Your live location and message go to {names}.", "Safety", "Emergency contact request"
            ).forEach { assertTrue("$lang does not translate \"$it\"", AppLanguage.translate(it) != it) }
        }
    }

    @Test fun persianBarWordsMatchTheWebClient() {
        AppLanguage.code = "fa"
        assertEquals("SOS روشن است", AppLanguage.translate("SOS is on"))
        assertEquals("من در امانم", AppLanguage.translate("I'm safe"))
        assertEquals("۱ ساعت بیشتر", AppLanguage.translate("+1 hour"))
        assertEquals("اشتباهی فرستاده شد", AppLanguage.translate("Sent by mistake"))
    }


    @Test fun theAccuracyLineKeepsNumberAndUnitTogetherInEveryLanguage() {
        val line = SosLogic.accuracyText(12.0)
        listOf("fa", "ar", "ru", "tr", "en").forEach { lang ->
            AppLanguage.code = lang
            val shown = AppLanguage.translate(line)
            assertTrue("$lang: $shown", shown.contains("12\u00A0"))
            assertFalse("$lang: $shown", shown.contains("12 "))
        }
        AppLanguage.code = "fa"
        assertEquals("دقت حدود 12\u00A0متر", AppLanguage.translate(line))
    }

    @Test fun rtlTextIsOneRightToLeftRunAndNamesKeepTheirOrder() {
        AppLanguage.code = "fa"
        val s = filled("{names} is on the way", "names" to "bob")
        assertTrue(s.startsWith("\u2067") && s.endsWith("\u2069"))
        assertTrue(s.contains("\u2068bob\u2069"))
        assertEquals("\u2067SOS روشن است\u2069", rtlRun("SOS روشن است"))
        AppLanguage.code = "en"
        assertEquals("bob is on the way", filled("{names} is on the way", "names" to "bob"))
        assertEquals("SOS is on", rtlRun("SOS is on"))
    }
}
