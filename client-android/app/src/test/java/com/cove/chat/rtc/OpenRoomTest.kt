package com.cove.chat.rtc

import com.cove.chat.ui.components.OpenRoomAr
import com.cove.chat.ui.components.OpenRoomFa
import com.cove.chat.ui.components.OpenRoomRu
import com.cove.chat.ui.components.OpenRoomTr
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OpenRoomTest {
    private fun json(s: String): JsonObject = Json.parseToJsonElement(s).jsonObject
    private val state = OpenRoomState().apply { onCapabilities(listOf("server_room")) }
    private fun roster(vararg names: String, channel: String = "server-room") = state.onServerEvent(
        "voice_state",
        json("""{"channel_id":"$channel","users":[${names.joinToString { """{"user_id":"id-$it","username":"$it","avatar_id":""}""" }}]}""")
    )
    private fun ended(reason: String) = state.onServerEvent("call_ended", json("""{"channel_id":"server-room","reason":"$reason"}"""))
    private fun error(text: String, channel: String = "server-room") =
        state.onServerEvent("call_error", json("""{"channel_id":"$channel","error":"$text"}"""))

    @Test fun entryFollowsTheCapability() {
        assertTrue(state.enabled.value)
        roster("Sara")
        state.onCapabilities(listOf("webrtc_sfu"))
        assertFalse(state.enabled.value)
        assertTrue(state.people.value.isEmpty())
    }

    @Test fun peopleFollowVoiceStateOfTheRoomOnly() {
        roster("Sara", "Amir")
        roster("Mina", channel = "abc")
        assertEquals(listOf("Sara", "Amir"), state.people.value.map { it.username })
        assertNull(state.people.value[0].avatarId)
        roster()
        assertTrue(state.people.value.isEmpty())
    }

    /** The server may replay the roster before the capability list is handled. */
    @Test fun rosterBeforeCapabilitiesIsKept() {
        val fresh = OpenRoomState()
        fresh.onServerEvent("voice_state", json("""{"channel_id":"server-room","users":[{"user_id":"1","username":"Sara"}]}"""))
        fresh.onCapabilities(listOf("server_room"))
        assertEquals(1, fresh.people.value.size)
    }

    @Test fun removedSaysSoOnce() {
        state.enter()
        ended("removed")
        assertEquals(OpenRoomNotice.Removed, state.notice.value)
        state.dismissNotice()
        ended("removed")
        assertNull(state.notice.value)
    }

    @Test fun switchedOff() {
        state.enter()
        ended("server_room_off")
        state.onCapabilities(emptyList())
        assertEquals(OpenRoomNotice.SwitchedOff, state.notice.value)
    }

    @Test fun switchedOffWhileDisconnected() {
        state.enter()
        state.onDisconnected()
        state.onCapabilities(emptyList())
        assertEquals(OpenRoomNotice.SwitchedOff, state.notice.value)
    }

    @Test fun fullAndRefused() {
        state.enter()
        error("call is full")
        assertEquals(OpenRoomNotice.Full, state.notice.value)
        state.enter()
        assertNull(state.notice.value)
        error("not a member of this channel")
        assertEquals(OpenRoomNotice.Refused, state.notice.value)
    }

    @Test fun nothingIsSaidOutsideTheRoom() {
        error("call is full")
        ended("removed")
        assertNull(state.notice.value)
        state.enter()
        error("call is full", channel = "abc")
        error("media session timed out")
        assertNull(state.notice.value)
        state.leave()
        state.onCapabilities(emptyList())
        assertNull(state.notice.value)
    }

    @Test fun rejoinAfterALostConnection() {
        state.enter()
        roster("Sara", "me")
        state.onDisconnected()
        assertTrue(state.people.value.isEmpty())
        roster("Sara")
        assertEquals(1, state.people.value.size)
        assertNull(state.notice.value)
        ended("removed")
        assertEquals(OpenRoomNotice.Removed, state.notice.value)
    }

    @Test fun resetForgetsTheServer() {
        roster("Sara")
        state.enter()
        state.reset()
        assertFalse(state.enabled.value)
        assertTrue(state.people.value.isEmpty())
        ended("removed")
        assertNull(state.notice.value)
    }

    @Test fun whoMayRemove() {
        assertTrue(OpenRoom.canRemove("moderator", null))
        assertTrue(OpenRoom.canRemove("moderator", "moderator"))
        assertFalse(OpenRoom.canRemove("moderator", "admin"))
        assertTrue(OpenRoom.canRemove("admin", "moderator"))
        assertFalse(OpenRoom.canRemove("admin", "owner"))
        assertTrue(OpenRoom.canRemove("owner", "admin"))
        assertFalse(OpenRoom.canRemove("", null))
    }

    @Test fun removeErrors() {
        assertEquals("You can't remove someone with a higher role.", OpenRoom.removeErrorText("voice.errors.higher_role"))
        assertEquals("That person is no longer here.", OpenRoom.removeErrorText("voice.errors.user_not_found"))
        assertEquals("The open room was switched off.", OpenRoom.removeErrorText("voice.errors.server_room_off"))
        assertEquals("Couldn't remove them.", OpenRoom.removeErrorText(null))
    }

    @Test fun namesLine() {
        fun line(vararg n: String) = OpenRoom.namesLine(n.toList(), { it })
        assertEquals("Nobody is here", line())
        assertEquals("Sara", line("Sara"))
        assertEquals("Sara, Amir and Mina", line("Sara", "Amir", "Mina"))
        assertEquals("Sara, Amir and 2 more", line("Sara", "Amir", "Mina", "Ali"))
    }

    @Test fun everyTextIsTranslated() {
        val texts = OpenRoomNotice.entries.map { it.text } + OpenRoom.NAME
        for (table in listOf(OpenRoomFa, OpenRoomAr, OpenRoomRu, OpenRoomTr)) {
            assertEquals(emptyList<String>(), texts.filter { it !in table })
        }
        assertEquals(OpenRoomFa.keys, OpenRoomAr.keys)
        assertEquals(OpenRoomRu.keys, OpenRoomTr.keys)
    }
}
