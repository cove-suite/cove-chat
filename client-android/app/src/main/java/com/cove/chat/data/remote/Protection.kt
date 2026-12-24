package com.cove.chat.data.remote

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.Duration
import java.time.Instant

const val PROTECTION_REQUIRED = "security.errors.protection_required"

/** The reason the server gives when it closes a socket for that; not a signed-out session. */
const val PROTECTION_CLOSE_REASON = "protection required"

enum class ProtectionGate {
    None,
    /** A dialog that "Later" closes until the next start. */
    Ask,
    /** Less than a day is left: the dialog has no "Later". */
    AskNow,
    /** Past due: nothing else of the app loads. */
    Block
}

fun dueInstant(due: String?): Instant? = due?.let { runCatching { java.time.OffsetDateTime.parse(it).toInstant() }.getOrNull() }

fun protectionGate(info: Protection?, blocked: Boolean, dismissed: Boolean, now: Instant): ProtectionGate {
    if (blocked) return ProtectionGate.Block
    if (info?.required != true) return ProtectionGate.None
    val due = dueInstant(info.dueAt)
    return when {
        due != null && !now.isBefore(due) -> ProtectionGate.Block
        due != null && Duration.between(now, due) < Duration.ofDays(1) -> ProtectionGate.AskNow
        dismissed -> ProtectionGate.None
        else -> ProtectionGate.Ask
    }
}

/** What the app knows about "Protect your account" for the session that is signed in. Memory only. */
object ProtectionState {
    var signedIn by mutableStateOf(false)
        private set

    /** Goes up with every sign-in and sign-out, so a late answer for another session is dropped. */
    var session by mutableIntStateOf(0)
        private set

    /** Goes up when the server should be asked again. */
    var checks by mutableIntStateOf(0)
        private set
    var info by mutableStateOf<Protection?>(null)
        private set

    /** A request was refused with [PROTECTION_REQUIRED]. */
    var blocked by mutableStateOf(false)
        private set
    var dismissed by mutableStateOf(false)

    fun start() = change(true)

    fun end() = change(false)

    private fun change(on: Boolean) {
        signedIn = on
        session++
        info = null
        blocked = false
        dismissed = false
    }

    fun check() {
        checks++
    }

    fun report() {
        if (!signedIn || blocked) return
        blocked = true
        check()
    }

    fun update(forSession: Int, next: Protection) {
        if (forSession != session) return
        info = next
        if (!next.required) blocked = false
    }
}
