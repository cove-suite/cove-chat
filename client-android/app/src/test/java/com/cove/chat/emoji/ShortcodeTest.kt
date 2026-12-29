package com.cove.chat.emoji

import com.cove.chat.data.model.CustomEmojiItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ShortcodeTest {
    @Test fun opensOnlyForAColonAtTheStartOrAfterASpaceWithTwoCharacters() {
        assertEquals("pa", Shortcode.query(":pa"))
        assertEquals("party_2", Shortcode.query("hi :party_2"))
        assertNull(Shortcode.query("hi :p"))
        assertNull(Shortcode.query("10:30"))
        assertNull(Shortcode.query("hi :)"))
        assertNull(Shortcode.query(":done: "))
    }

    @Test fun picksReplaceTheTypedPart() {
        assertEquals("go :parrot: ", Shortcode.apply("go :par", "parrot"))
        assertEquals("plain", Shortcode.apply("plain", "parrot"))
    }

    @Test fun namesStartingWithTheQueryComeFirst() {
        val items = listOf("big_cat", "catfish", "cat", "dog").map { CustomEmojiItem(name = it, url = "") }
        assertEquals(listOf("cat", "catfish", "big_cat"), Shortcode.filter(items, "cat").map { it.name })
        assertEquals(1, Shortcode.filter(items, "cat", limit = 1).size)
    }
}
