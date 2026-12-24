package com.cove.chat.ui.screens

import java.time.LocalDate
import java.time.ZoneOffset
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ChatSearchTextTest {
    @Test fun theSnippetKeepsTheOriginalLettersOfTheMatch() {
        assertEquals(Snippet("Meet at the ", "Café", " today"), snippetAround("Meet at the\nCafé today", "cafe"))
        assertEquals("مُحَمَّد", snippetAround("قال مُحَمَّد هنا", "محمد").match)
    }

    @Test fun aLateMatchIsCutSoItStaysVisible() {
        val s = snippetAround("a".repeat(60) + "needle", "needle", lead = 5)
        assertEquals(Snippet("…aaaaa", "needle", ""), s)
    }

    @Test fun withoutAMatchTheWholeLineShows() {
        assertEquals(Snippet("", "", "hello there"), snippetAround("hello  there", "zzz"))
        assertEquals(Snippet("", "", "hello"), snippetAround("hello", " "))
    }

    private fun row(sentAt: String) =
        searchRowDate(sentAt, LocalDate.of(2026, 12, 24), ZoneOffset.UTC, Locale.ENGLISH, "Yesterday", "Today, %s")

    @Test fun rowDatesAreRelativeThenShort() {
        assertTrue(row("2026-12-24T18:12:00Z").startsWith("Today, 6:12"))
        assertEquals("Yesterday", row("2026-12-23T01:00:00Z"))
        assertEquals("Dec 18", row("2026-12-18T10:00:00Z"))
        assertEquals("Dec 18, 2025", row("2025-12-18T10:00:00Z"))
        assertEquals("", row("not a date"))
    }
}
