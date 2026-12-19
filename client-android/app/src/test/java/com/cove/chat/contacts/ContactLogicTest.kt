package com.cove.chat.contacts

import com.cove.chat.data.model.Channel
import com.cove.chat.data.model.Relationship
import com.cove.chat.data.model.UserSummary
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

private fun assertTrue(cond: Boolean, message: String = "") = Assert.assertTrue(message, cond)
private fun assertFalse(cond: Boolean, message: String = "") = Assert.assertFalse(message, cond)

class ContactLogicTest {
    private val target = CardTarget("u1", "deniz", "cove.example.org")
    private val details = ContactDetails("+905320000000", "d@example.org")

    private fun body(vararg extra: String) =
        """{"v":1,"user_id":"u1","username":"deniz","domain":"cove.example.org"${extra.joinToString("") { ",$it" }}}"""

    private fun obj(s: String): JsonObject = Json.parseToJsonElement(s).jsonObject

    @Test fun `parses a card with and without details`() {
        assertEquals(ContactBody("u1", "deniz", "cove.example.org"), ContactLogic.parseBody(body()))
        val full = ContactLogic.parseBody(body("\"phone\":\"+905320000000\"", "\"email\":\"d@example.org\""))
        assertEquals("+905320000000", full?.phone)
        assertEquals("d@example.org", full?.email)
    }

    @Test fun `refuses a body that is not a card`() {
        listOf(null, "", "x", "[]", "null", """{"v":2,"user_id":"u","username":"n","domain":"d"}""", """{"v":1}""",
            body().replace("\"u1\"", "\"\""), body().replace("\"deniz\"", "3")).forEach {
            assertNull("should refuse: $it", ContactLogic.parseBody(it))
        }
    }

    @Test fun `drops empty or oversized details`() {
        val c = ContactLogic.parseBody(body("\"phone\":\"\"", "\"email\":\"" + "a".repeat(300) + "\""))
        assertNotNull(c)
        assertEquals("", c!!.phone)
        assertEquals("", c.email)
    }

    @Test fun `only saved fields are offered`() {
        assertEquals(emptyList<CardField>(), ContactLogic.offeredFields(null))
        assertEquals(emptyList<CardField>(), ContactLogic.offeredFields(ContactDetails()))
        assertEquals(listOf(CardField.Phone), ContactLogic.offeredFields(ContactDetails(phone = "+90")))
        assertEquals(listOf(CardField.Phone, CardField.Email), ContactLogic.offeredFields(details))
    }

    @Test fun `an own card carries only what is ticked`() {
        val none = obj(ContactLogic.buildBody(target, true, details))
        assertFalse("phone" in none)
        assertFalse("email" in none)
        val phoneOnly = obj(ContactLogic.buildBody(target, true, details, setOf(CardField.Phone)))
        assertTrue("phone" in phoneOnly)
        assertFalse("email" in phoneOnly)
        val both = obj(ContactLogic.buildBody(target, true, details, setOf(CardField.Phone, CardField.Email)))
        assertTrue("phone" in both && "email" in both)
        assertEquals("deniz", both["username"].toString().trim('"'))
    }

    @Test fun `a field that is not saved cannot go on the card`() {
        val b = obj(ContactLogic.buildBody(target, true, ContactDetails(email = "d@example.org"), setOf(CardField.Phone, CardField.Email)))
        assertFalse("phone" in b)
        assertTrue("email" in b)
    }

    @Test fun `someone else's card never carries phone or email`() {
        val b = obj(ContactLogic.buildBody(target, false, details, setOf(CardField.Phone, CardField.Email)))
        assertFalse("phone" in b)
        assertFalse("email" in b)
    }

    @Test fun `the consent card is my own with exactly the ticked fields`() {
        assertNull(ContactLogic.consentBody(null, details, emptySet()))
        val declined = obj(ContactLogic.consentBody(target, details, emptySet())!!)
        assertFalse("phone" in declined)
        val ticked = obj(ContactLogic.consentBody(target, details, setOf(CardField.Email))!!)
        assertTrue("email" in ticked)
        assertFalse("phone" in ticked)
        // A box ticked for something not saved does not put anything on the card.
        val unsaved = obj(ContactLogic.consentBody(target, ContactDetails(), setOf(CardField.Phone, CardField.Email))!!)
        assertFalse("phone" in unsaved || "email" in unsaved)
    }

    @Test fun `validates phone numbers like the server`() {
        listOf("", "+90 (532) 000-00 00", "12345", "+1 555 0100").forEach { assertTrue(ContactLogic.validPhone(it), it) }
        listOf("123", "call me please", "555+1234", "1".repeat(21), "1234567890123456").forEach { assertFalse(ContactLogic.validPhone(it), it) }
    }

    @Test fun `validates email addresses`() {
        listOf("", "a@b.co", "first.last@example.org").forEach { assertTrue(ContactLogic.validEmail(it), it) }
        listOf("a", "a@b", "a b@c.de", "Ali <a@b.co>", "a".repeat(250) + "@b.co").forEach { assertFalse(ContactLogic.validEmail(it), it) }
    }

    @Test fun `builds links and addresses`() {
        assertEquals("tel:+905320000000", ContactLogic.telUri("+90 (532) 000-00 00"))
        assertEquals("mailto:d@example.org", ContactLogic.mailUri("d@example.org"))
        assertEquals("ali", ContactLogic.shownAddress("ali", "a.org", "a.org"))
        assertEquals("jonas@talk.example.org", ContactLogic.shownAddress("jonas", "talk.example.org", "a.org"))
        assertEquals("Contact: deniz", ContactLogic.previewText(body()))
        assertEquals("Sent a contact", ContactLogic.previewText("nope"))
    }

    @Test fun `lists friends first then members, without me, the system account or doubles`() {
        val friend = Relationship("me", "f1", "friend", UserSummary("f1", "mina", "cove.example.org"))
        val blocked = Relationship("me", "x", "blocked", UserSummary("x", "x"))
        val channel = Channel(
            id = "c1", name = "general", members = listOf("me", "f1", "m1", "r1", "sys"),
            memberNames = mapOf("me" to "deniz", "f1" to "mina", "m1" to "sara", "r1" to "jonas", "sys" to "Cove"),
            memberAvatars = mapOf("m1" to "av1"), memberRemote = mapOf("r1" to true),
            memberDomains = mapOf("r1" to "talk.example.org"), memberSystem = mapOf("sys" to true)
        )
        val list = ContactLogic.candidates(listOf(friend, blocked), channel, "me", "cove.example.org")
        assertEquals(listOf("mina", "sara", "jonas"), list.map { it.username })
        assertEquals(listOf(true, false, false), list.map { it.friend })
        assertEquals("cove.example.org", list[1].domain)
        assertEquals("av1", list[1].avatarId)
        assertTrue(list[2].remote)
        assertEquals("talk.example.org", list[2].domain)
        assertEquals(listOf("sara"), ContactLogic.filter(list, "SA").map { it.username })
        assertEquals(listOf("jonas"), ContactLogic.filter(list, "talk.example").map { it.username })
        assertEquals(3, ContactLogic.filter(list, "  ").size)
    }

    @Test fun `picks the muted line of a card bubble`() {
        val own = "cove.example.org"
        assertEquals(ContactLogic.Subline.Server("talk.example.org"), ContactLogic.subline(false, true, "talk.example.org", own, false, true, "+1 555 0100"))
        assertEquals(ContactLogic.Subline.Phone("+1 555 0100"), ContactLogic.subline(false, false, own, own, false, true, "+1 555 0100"))
        assertEquals(ContactLogic.Subline.YourCard, ContactLogic.subline(false, false, own, own, true, false, "+1 555 0100"))
        assertNull(ContactLogic.subline(false, false, own, own, false, false, ""))
        assertNull(ContactLogic.subline(false, true, own, own, false, false, ""))
    }

    @Test fun `a deleted account has no line and previews as Deleted account`() {
        assertNull(ContactLogic.subline(true, true, "talk.example.org", "cove.example.org", true, true, "+1 555 0100"))
        assertEquals("Contact: deniz", ContactLogic.previewText(body()))
        ContactLogic.markDeleted("u1")
        try {
            assertEquals("Contact: Deleted account", ContactLogic.previewText(body()))
        } finally {
            ContactLogic.deletedIds.value = emptySet()
        }
    }
}
