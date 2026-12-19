package com.cove.chat.sos

import com.cove.chat.data.model.Message
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class SosLogicTest {
    private val t0 = Instant.parse("2026-12-19T14:20:00Z").toEpochMilli()
    private fun iso(ms: Long) = Instant.ofEpochMilli(ms).toString()
    private fun state(status: String = "active", start: Long = t0, hours: Long = 1, extra: SosState.() -> SosState = { this }) =
        SosState(id = "s1", userId = "u1", status = status, startedAt = iso(start), expiresAt = iso(start + hours * SosLogic.HOUR_MS)).extra()

    // ── The time left ──────────────────────────────────────────────────────────────────────────────────────────
    @Test fun `time left drops zero parts`() {
        fun left(min: Long, lang: String = "en") = SosLogic.leftText(t0 + min * 60_000, t0, lang)
        assertEquals("45 min left", left(45))
        assertEquals("1 h left", left(60))
        assertEquals("8 h left", left(480))
        assertEquals("1 h 5 min left", left(65))
        assertEquals("0 min left", left(0))
    }

    @Test fun `a fresh hour reads as 1 h even when the server end is a moment late`() {
        fun left(msLeft: Long) = SosLogic.leftText(t0 + msLeft, t0, "en")
        assertEquals("1 h left", left(3_600_000))
        assertEquals("1 h left", left(3_600_000 + 20_000))
        assertEquals("1 h left", left(3_600_000 - 25_000))
        assertEquals("1 h 1 min left", left(3_600_000 + 40_000))
        assertEquals("1 min left", left(20_000))
        assertEquals("0 min left", left(0))
        assertEquals("0 min left", left(-5_000))
        assertEquals(60, SosLogic.minutesLeft(t0 + 3_610_000, t0))
        assertEquals(1, SosLogic.minutesLeft(t0 + 1, t0))
    }

    @Test fun `the unit stays with its number in the accuracy line`() {
        assertTrue(SosLogic.accuracyText(12.0).endsWith("12\u00A0m"))
        assertFalse(SosLogic.accuracyText(12.0).contains("12 m"))
    }

    @Test fun `time left uses one digit set per language`() {
        fun left(min: Long, lang: String) = SosLogic.leftText(t0 + min * 60_000, t0, lang)
        assertEquals("۱ ساعت مانده", left(60, "fa"))
        assertEquals("۱ ساعت و ۵ دقیقه مانده", left(65, "fa"))
        assertEquals("۴۵ دقیقه مانده", left(45, "fa"))
        assertEquals("متبقٍ 1 س", left(60, "ar"))
        assertEquals("осталось 1 ч 5 мин", left(65, "ru"))
        assertEquals("45 dk kaldı", left(45, "tr"))
    }

    // ── The hold ───────────────────────────────────────────────────────────────────────────────────────────────
    @Test fun `the hold fills over two seconds`() {
        assertEquals(0f, SosLogic.holdProgress(t0, t0), 0.0001f)
        assertEquals(0.5f, SosLogic.holdProgress(t0, t0 + 1000), 0.0001f)
        assertEquals(1f, SosLogic.holdProgress(t0, t0 + 5000), 0.0001f)
        assertEquals(0f, SosLogic.holdProgress(t0, t0 - 50), 0.0001f)
    }

    @Test fun `a hold is complete only at two seconds`() {
        assertFalse(SosLogic.holdComplete(t0, t0 + 1999))
        assertTrue(SosLogic.holdComplete(t0, t0 + 2000))
    }

    // ── The countdown ──────────────────────────────────────────────────────────────────────────────────────────
    @Test fun `the countdown shows 5 to 1 and then sends`() {
        assertEquals(5, SosLogic.countdownLeft(t0, t0))
        assertEquals(5, SosLogic.countdownLeft(t0, t0 + 1))
        assertEquals(4, SosLogic.countdownLeft(t0, t0 + 1000))
        assertEquals(3, SosLogic.countdownLeft(t0, t0 + 2500))
        assertEquals(1, SosLogic.countdownLeft(t0, t0 + 4999))
        assertEquals(0, SosLogic.countdownLeft(t0, t0 + 5000))
        assertEquals(0, SosLogic.countdownLeft(t0, t0 + 9000))
        assertFalse(SosLogic.countdownDone(t0, t0 + 4999))
        assertTrue(SosLogic.countdownDone(t0, t0 + 5000))
    }

    @Test fun `a clock that jumps back never shows more than five`() {
        assertEquals(5, SosLogic.countdownLeft(t0, t0 - 10_000))
    }

    // ── The active bar ─────────────────────────────────────────────────────────────────────────────────────────
    @Test fun `the bar shows while the SOS is on and not past its end`() {
        assertNull(SosLogic.bar(null, t0))
        assertNull(SosLogic.bar(state("safe"), t0 + 1000))
        assertNull(SosLogic.bar(state("cancelled"), t0))
        assertNull(SosLogic.bar(state(), t0 + SosLogic.HOUR_MS))
        val bar = SosLogic.bar(state(), t0 + 60_000)
        assertNotNull(bar)
        assertEquals(t0 + SosLogic.HOUR_MS, bar!!.untilMs)
    }

    @Test fun `another hour is offered until eight hours in all`() {
        assertTrue(SosLogic.bar(state(hours = 1), t0)!!.canExtend)
        assertTrue(SosLogic.bar(state(hours = 7), t0)!!.canExtend)
        assertFalse(SosLogic.bar(state(hours = 8), t0)!!.canExtend)
    }

    // ── The card states ────────────────────────────────────────────────────────────────────────────────────────
    @Test fun `a card follows the status`() {
        assertEquals(SosCard.Active, SosLogic.card(null, state(), t0 + 1000))
        assertEquals(SosCard.Safe, SosLogic.card(null, state("safe"), t0))
        assertEquals(SosCard.Cancelled, SosLogic.card(null, state("cancelled"), t0))
        assertEquals(SosCard.Ended, SosLogic.card(null, state("ended"), t0))
    }

    @Test fun `an active SOS past its end reads as ended even before the server says so`() {
        assertEquals(SosCard.Ended, SosLogic.card(null, state(), t0 + SosLogic.HOUR_MS + 1))
    }

    @Test fun `a message without state is active until told otherwise`() {
        assertEquals(SosCard.Active, SosLogic.card(SosBody(), null, t0))
    }

    @Test fun `a contact request is its own card with its own status`() {
        val body = SosBody(kind = "contact_request")
        assertEquals(SosCard.Request("waiting"), SosLogic.card(body, null, t0))
        assertEquals(SosCard.Request("accepted"), SosLogic.card(body, SosState(kind = "contact_request", status = "accepted"), t0))
        assertEquals(SosCard.Request("closed"), SosLogic.card(null, SosState(kind = "contact_request", status = "closed"), t0))
    }

    // ── Reading a body ─────────────────────────────────────────────────────────────────────────────────────────
    @Test fun `parses an SOS body and a request body`() {
        val b = SosLogic.parseBody("""{"v":1,"note":"I need help","started_at":"2026-12-19T14:20:00Z","phone":"+905320000000"}""")!!
        assertEquals("I need help", b.note)
        assertEquals("+905320000000", b.phone)
        assertFalse(b.isRequest)
        assertTrue(SosLogic.parseBody("""{"v":1,"kind":"contact_request","started_at":"x"}""")!!.isRequest)
    }

    @Test fun `refuses a body that is not valid`() {
        listOf(null, "", "x", "[]", """{"v":2}""", """{"note":"x"}""").forEach { assertNull("should refuse: $it", SosLogic.parseBody(it)) }
    }

    @Test fun `a long note is cut to the limit`() {
        val b = SosLogic.parseBody("""{"v":1,"note":"${"a".repeat(500)}"}""")!!
        assertEquals(SosLogic.MAX_NOTE, b.note.length)
    }

    // ── Who may ring through mute ──────────────────────────────────────────────────────────────────────────────
    @Test fun `only an accepted asker rings through mute and never for a request or for myself`() {
        val sos = SosBody(note = "x")
        assertTrue(SosLogic.ringsThroughMute(sos, "u1", "me", setOf("u1")))
        assertFalse(SosLogic.ringsThroughMute(sos, "u2", "me", setOf("u1")))
        assertFalse(SosLogic.ringsThroughMute(sos, "me", "me", setOf("me")))
        assertFalse(SosLogic.ringsThroughMute(SosBody(kind = "contact_request"), "u1", "me", setOf("u1")))
        assertFalse(SosLogic.ringsThroughMute(null, "u1", "me", setOf("u1")))
    }

    // ── Contacts and who is coming ─────────────────────────────────────────────────────────────────────────────
    @Test fun `an SOS needs one person who agreed and goes to accepted ones only`() {
        val list = listOf(SosContact("a", "mina", status = "accepted"), SosContact("b", "ali", status = "waiting"), SosContact("c", "zoe", status = "accepted"))
        assertEquals("mina, zoe", SosLogic.recipients(list))
        assertTrue(SosLogic.canSend(list))
        assertFalse(SosLogic.canSend(list.filter { !it.accepted }))
        assertFalse(SosLogic.canSend(emptyList()))
    }

    @Test fun `names of people on the way leave out me and unknown ids`() {
        val names = mapOf("a" to "mina", "b" to "ali", "me" to "me")
        assertEquals(listOf("mina", "ali"), SosLogic.onTheWay(listOf("a", "me", "zzz", "b"), names, "me"))
        assertTrue(SosLogic.iAmComing(SosState(onMyWay = listOf("me")), "me"))
        assertFalse(SosLogic.iAmComing(SosState(onMyWay = listOf("a")), "me"))
        assertFalse(SosLogic.iAmComing(null, "me"))
    }

    @Test fun `people on the way are named, me first, and a known id is never someone`() {
        val names = mapOf("a" to "mina", "b" to "ali")
        assertEquals(listOf("You", "mina", "Someone"), SosLogic.comingNames(listOf("a", "me", "zzz"), names, "me", "You", "Someone"))
        assertEquals(listOf("ali"), SosLogic.comingNames(listOf("b"), names, "me", "You", "Someone"))
        assertEquals(emptyList<String>(), SosLogic.comingNames(emptyList(), names, "me", "You", "Someone"))
    }

    // ── Updates ────────────────────────────────────────────────────────────────────────────────────────────────
    private fun message(id: String) = Message(id = id, channelId = "c", senderId = "u1", type = "sos", ciphertext = "", nonce = "")

    @Test fun `an update changes only its message`() {
        val updated = SosLogic.applyUpdate(listOf(message("m1"), message("m2")), SosUpdateEvent("c", "m2", state("safe")))
        assertNull(updated[0].sosState)
        assertEquals("safe", updated[1].sosState?.status)
    }

    @Test fun `an update without state changes nothing`() {
        val list = listOf(message("m1"))
        assertEquals(list, SosLogic.applyUpdate(list, SosUpdateEvent("c", "m1", null)))
    }

    @Test fun `the wire shapes decode`() {
        val json = Json { ignoreUnknownKeys = true }
        val e = json.decodeFromString<SosUpdateEvent>("""{"channel_id":"c","message_id":"m","sos_state":{"id":"s","user_id":"u","status":"active","lat":41.0,"lng":29.0,"acc":12.5,"on_my_way":["a"],"started_at":"2026-12-19T14:20:00Z","expires_at":"2026-12-19T15:20:00Z"}}""")
        assertEquals(41.0, e.sosState!!.lat!!, 0.0)
        assertEquals(listOf("a"), e.sosState!!.onMyWay)
        val env = json.decodeFromString<SosEnvelope>("""{"sos_state":null}""")
        assertNull(env.sosState)
        val c = json.decodeFromString<SafetyContactEvent>("""{"owner_id":"o","contact_id":"c","status":"removed"}""")
        assertEquals("removed", c.status)
    }

    // ── Words and links ────────────────────────────────────────────────────────────────────────────────────────
    @Test fun `previews name the kind`() {
        assertEquals("SOS", SosLogic.previewText("""{"v":1,"started_at":"x"}"""))
        assertEquals("SOS: I need help", SosLogic.previewText("""{"v":1,"note":"I need help"}"""))
        assertEquals("Emergency contact request", SosLogic.previewText("""{"v":1,"kind":"contact_request"}"""))
        assertEquals("SOS", SosLogic.previewText(null))
    }

    @Test fun `a call is only a dial link and only for a shared phone`() {
        assertEquals("tel:+905320000000", SosLogic.callUri(SosBody(phone = "+90 532 000 00 00")))
        assertNull(SosLogic.callUri(SosBody()))
        assertNull(SosLogic.callUri(null))
        assertEquals("tel:112", SosLogic.emergencyUri(" 112 "))
        assertNull(SosLogic.emergencyUri("  "))
    }

    @Test fun `the emergency number keeps dialable characters and fits sixteen`() {
        assertEquals("+90 (212) 123", SosLogic.cleanNumber("+90 (212) 123abc"))
        assertEquals(16, SosLogic.cleanNumber("1".repeat(40)).length)
    }

    @Test fun `accuracy reads as a rounded radius or nothing`() {
        assertEquals("Accurate to about 15\u00A0m", SosLogic.accuracyText(15.4))
        assertEquals("", SosLogic.accuracyText(0.0))
        assertEquals("", SosLogic.accuracyText(null))
    }

    @Test fun `a notification id is stable per message and clear of the call and whisper ranges`() {
        assertEquals(SosLogic.notificationId("m1"), SosLogic.notificationId("m1"))
        assertTrue(SosLogic.notificationId("m1") in 300_000..400_000)
    }
}
