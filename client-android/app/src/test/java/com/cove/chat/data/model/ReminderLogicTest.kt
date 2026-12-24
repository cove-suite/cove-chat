package com.cove.chat.data.model

import com.cove.chat.ui.components.AppLanguage
import com.cove.chat.ui.components.t
import com.cove.chat.ui.screens.isForwardable
import com.cove.chat.ui.screens.isSaveable
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime

class ReminderLogicTest {
    private val berlin = ZoneId.of("Europe/Berlin")
    private fun at(y: Int, m: Int, d: Int, h: Int, min: Int = 0) = ZonedDateTime.of(y, m, d, h, min, 0, 0, berlin)
    private fun choice(now: ZonedDateTime, kind: ReminderKind) = ReminderLogic.choices(now).firstOrNull { it.kind == kind }
        ?.let { java.time.Instant.ofEpochMilli(it.epochMillis).atZone(berlin) }

    @After fun resetLanguage() { AppLanguage.code = "en" }

    @Test fun thisEveningHidesAfterFive() {
        assertEquals(at(2026, 12, 23, 18), choice(at(2026, 12, 23, 16, 59), ReminderKind.ThisEvening))
        assertNull(choice(at(2026, 12, 23, 17), ReminderKind.ThisEvening))
        assertEquals(3, ReminderLogic.choices(at(2026, 12, 23, 20)).size)
    }

    @Test fun nextMondayOnAMondayIsAWeekAway() {
        assertEquals(at(2026, 12, 28, 9), choice(at(2026, 12, 21, 8), ReminderKind.NextMonday))
        assertEquals(at(2026, 12, 28, 9), choice(at(2026, 12, 27, 23), ReminderKind.NextMonday))
    }

    @Test fun clockChangesKeepTheWallTime() {
        // Berlin springs forward on 29 March 2026 and falls back on 25 October 2026.
        assertEquals(at(2026, 3, 30, 9), choice(at(2026, 3, 28, 12), ReminderKind.NextMonday))
        assertEquals(at(2026, 3, 29, 9), choice(at(2026, 3, 28, 12), ReminderKind.TomorrowMorning))
        assertEquals(at(2026, 10, 26, 9), choice(at(2026, 10, 24, 12), ReminderKind.NextMonday))
        val before = at(2026, 3, 29, 1, 30)
        assertEquals(3_600_000L, choice(before, ReminderKind.InOneHour)!!.toInstant().toEpochMilli() - before.toInstant().toEpochMilli())
    }

    @Test fun timesAreInTheAppLanguage() {
        val now = at(2026, 12, 23, 12).toInstant().toEpochMilli()
        fun label(z: ZonedDateTime, lang: String) = ReminderLogic.whenLabel(z.toInstant().toEpochMilli(), now, lang, berlin, ::t)
        assertTrue(label(at(2026, 12, 24, 9), "en").startsWith("Tomorrow, 9:00"))
        assertTrue(label(at(2026, 12, 25, 18), "en").startsWith("Friday, "))
        AppLanguage.code = "ru"
        assertTrue(label(at(2026, 12, 24, 9), "ru").startsWith("Завтра, "))
    }

    @Test fun bodyNeedsBothIds() {
        assertEquals(ReminderTarget("c", "m"), ReminderLogic.parseBody("""{"channel_id":"c","message_id":"m"}"""))
        assertNull(ReminderLogic.parseBody("""{"channel_id":"c"}"""))
        assertNull(ReminderLogic.parseBody("[decryption failed]"))
    }

    @Test fun settingAgainMovesTheReminder() {
        val a = Reminder("1", "c", "m", "2026-12-24T09:00:00Z")
        val b = Reminder("2", "c", "n", "2026-12-23T09:00:00Z")
        val list = ReminderLogic.upsert(ReminderLogic.upsert(listOf(a), b), a.copy(remindAt = "2026-12-22T09:00:00Z"))
        assertEquals(listOf("1", "2"), list.map { it.id })
        assertEquals(1, ReminderLogic.upsert(list, a.copy(id = "3")).count { it.messageId == "m" })
    }

    private fun message(id: String) = Message(id = id, channelId = "c", senderId = "u", ciphertext = "", nonce = "")
    @Test fun cardStates() {
        fun look(r: Result<Message>) = ReminderLogic.lookup(r) { it is IllegalAccessException }
        assertEquals(ReminderLookup.Found(message("m")), look(Result.success(message("m"))))
        assertEquals(ReminderLookup.Gone, look(Result.failure(IllegalAccessException())))
        assertEquals(ReminderLookup.Failed, look(Result.failure(java.io.IOException())))
    }

    @Test fun previewsAreShortTranslatedTextNotTheBody() {
        val m = message("m").copy(type = "reminder", ciphertext = "anything")
        assertEquals("Reminder", m.previewText())
        for (lang in listOf("fa", "ar", "ru", "tr")) {
            AppLanguage.code = lang
            assertNotEquals("Reminder", t(m.previewText()))
        }
    }

    @Test fun remindersAreNotForwardedSavedOrEdited() {
        assertFalse(isForwardable("reminder"))
        assertFalse(isSaveable("reminder"))
        assertFalse(com.cove.chat.ui.screens.selectionActions(listOf(com.cove.chat.ui.screens.SelectedMessage("me", "reminder")), false).canEdit("me"))
    }

    @Test fun myOwnReminderStillNotifies() {
        assertTrue(ReminderLogic.notifies("reminder", "me", "me"))
        assertFalse(ReminderLogic.notifies("text", "me", "me"))
        assertTrue(ReminderLogic.notifies("text", "other", "me"))
    }
}
