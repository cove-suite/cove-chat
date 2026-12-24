package com.cove.chat.notify

import com.cove.chat.data.model.Channel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BadgeRulesTest {
    private val now = 1_800_000_000_000L

    @Test fun mutedAndArchivedChatsDoNotCount() {
        assertTrue(BadgeRules.counts(Channel(id = "c"), now))
        assertTrue(BadgeRules.counts(null, now))
        assertFalse(BadgeRules.counts(Channel(id = "c", archived = true), now))
        assertFalse(BadgeRules.counts(Channel(id = "c", mutedUntil = "2100-01-01T00:00:00Z"), now))
        assertTrue(BadgeRules.counts(Channel(id = "c", mutedUntil = "2001-01-01T00:00:00Z"), now))
    }

    @Test fun readingElsewhereOnlyLowersTheNumber() {
        assertEquals(0, BadgeRules.number(shown = 4, unread = 0))
        assertEquals(2, BadgeRules.number(shown = 4, unread = 2))
        assertEquals(4, BadgeRules.number(shown = 4, unread = 9))
    }
}
