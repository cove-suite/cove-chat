package com.cove.chat.rtc

import com.cove.chat.data.model.ServerRoles
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** One person in the open room, from `voice_state`. */
data class OpenRoomPerson(val userId: String, val username: String, val avatarId: String? = null)

/** Why this phone is no longer in the open room, or could not get in. */
enum class OpenRoomNotice(val text: String) {
    Removed("You were removed from the open room."),
    SwitchedOff("The open room was switched off."),
    Full("The open room is full."),
    Refused("You can't join the open room right now.")
}

/** The server's one call everyone may join (docs/open-room.md). Its id is a call id, never a chat. */
object OpenRoom {
    const val ID = "server-room"
    const val CAPABILITY = "server_room"
    /** English source of the room's name, translated where it is drawn. */
    const val NAME = "Open room"

    /** Moderators and above may remove people, never someone of a higher role. */
    fun canRemove(myRole: String?, theirRole: String?): Boolean =
        ServerRoles.isStaff(myRole) && rank(theirRole) <= rank(myRole)

    private fun rank(role: String?): Int = when (ServerRoles.normalize(role)) {
        ServerRoles.OWNER -> 3
        ServerRoles.ADMIN -> 2
        ServerRoles.MODERATOR -> 1
        else -> 0
    }

    /** What to say when removing someone failed; [error] is the server's error key. */
    fun removeErrorText(error: String?): String = when {
        error == null -> "Couldn't remove them."
        "higher_role" in error -> "You can't remove someone with a higher role."
        "server_room_off" in error -> "The open room was switched off."
        "user_not_found" in error -> "That person is no longer here."
        else -> "Couldn't remove them."
    }

    /** The line under the entry: who is inside. [t] translates, [isolate] keeps a name's direction to itself. */
    fun namesLine(names: List<String>, t: (String) -> String, isolate: (String) -> String = { it }, comma: String = ", "): String {
        if (names.isEmpty()) return t("Nobody is here")
        val n = names.map(isolate)
        return when {
            n.size == 1 -> n[0]
            n.size <= 3 -> t("{names} and {last}").replace("{names}", n.dropLast(1).joinToString(comma)).replace("{last}", n.last())
            else -> t("{names} and {n} more").replace("{names}", n.take(2).joinToString(comma)).replace("{n}", (n.size - 2).toString())
        }
    }
}

/** What this phone knows about the open room: whether there is one, who is in it, and why it last left. */
class OpenRoomState {
    private val _enabled = MutableStateFlow(false)
    val enabled: StateFlow<Boolean> = _enabled.asStateFlow()
    private val _people = MutableStateFlow<List<OpenRoomPerson>>(emptyList())
    val people: StateFlow<List<OpenRoomPerson>> = _people.asStateFlow()
    private val _notice = MutableStateFlow<OpenRoomNotice?>(null)
    val notice: StateFlow<OpenRoomNotice?> = _notice.asStateFlow()

    /** True while this phone's call screen is the open room's. The account's other devices hear the same events. */
    private var inRoom = false

    fun onCapabilities(capabilities: List<String>) {
        val on = OpenRoom.CAPABILITY in capabilities
        _enabled.value = on
        if (!on) {
            _people.value = emptyList()
            end(OpenRoomNotice.SwitchedOff)
        }
    }

    /** The server replays who is inside after every connect, so what was known before is dropped. */
    fun onDisconnected() { _people.value = emptyList() }

    /** `voice_state`, `call_ended` and `call_error`; events of other calls are ignored. */
    fun onServerEvent(type: String, payload: JsonObject) {
        if (payload.str("channel_id") != OpenRoom.ID) return
        when (type) {
            "voice_state" -> _people.value = (payload["users"] as? JsonArray).orEmpty().mapNotNull { e ->
                val o = e as? JsonObject ?: return@mapNotNull null
                val id = o.str("user_id") ?: return@mapNotNull null
                OpenRoomPerson(id, o.str("username") ?: "User", o.str("avatar_id")?.takeIf { it.isNotBlank() })
            }
            "call_ended" -> when (payload.str("reason")) {
                "removed" -> end(OpenRoomNotice.Removed)
                "server_room_off" -> end(OpenRoomNotice.SwitchedOff)
            }
            // Other errors are about the media session; the call engine handles those itself.
            "call_error" -> when (payload.str("error")) {
                "call is full" -> end(OpenRoomNotice.Full)
                "not a member of this channel" -> end(OpenRoomNotice.Refused)
            }
        }
    }

    /** The call screen of the room opened. */
    fun enter() {
        inRoom = true
        _notice.value = null
    }

    /** The call screen of the room closed. */
    fun leave() { inRoom = false }

    fun dismissNotice() { _notice.value = null }

    fun reset() {
        inRoom = false
        _enabled.value = false
        _people.value = emptyList()
        _notice.value = null
    }

    private fun end(why: OpenRoomNotice) {
        if (!inRoom) return
        inRoom = false
        _notice.value = why
    }

    private fun JsonObject.str(key: String) = (this[key] as? JsonPrimitive)?.contentOrNull
}
