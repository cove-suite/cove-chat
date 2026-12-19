package com.cove.chat.sos

import com.cove.chat.contacts.ContactLogic
import com.cove.chat.data.model.Message
import com.cove.chat.location.LocationLogic
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/** What an `sos` message looks like right now (mirrors client-web `domains/sos`). */
sealed interface SosCard {
    /** An emergency-contact request line; [status] is waiting, accepted or closed. */
    data class Request(val status: String) : SosCard
    data object Active : SosCard
    data object Safe : SosCard
    data object Cancelled : SosCard
    data object Ended : SosCard
}

/** The active bar: how long is left and whether another hour may be added. */
data class SosBar(val untilMs: Long, val canExtend: Boolean)

/** The send flow's phases. */
enum class SendPhase { Hold, Countdown, Sending }

/**
 * The rules of SOS that have no screen: the hold and the countdown, the card and bar states, which message rings
 * through mute, and the links. Pure, so it is unit tested.
 */
object SosLogic {
    const val HOLD_MS = 2_000L
    const val COUNTDOWN_SECONDS = 5
    const val MAX_NOTE = 200
    const val MAX_NUMBER = 16
    const val MAX_CONTACTS = 5
    const val HOUR_MS = 3_600_000L
    const val MAX_DURATION_MS = 8 * HOUR_MS

    private val json = Json { ignoreUnknownKeys = true }

    // ── The time left ─────────────────────────────────────────────────────────────────────────────────────────

    /** A number in the digits the language uses: Persian digits for Persian, Latin for everything else. */
    fun localDigits(value: Int, lang: String): String =
        if (lang.substringBefore('-') == "fa") value.toString().map { '\u06f0' + (it - '0') }.joinToString("") else value.toString()

    /**
     * Whole minutes left, to the nearest minute (never negative, and 1 while any time is left). A fresh one-hour SOS
     * reads "1 h left": the server stamps the end a moment after the start, so rounding up would show "1 h 1 min left".
     */
    fun minutesLeft(untilMs: Long, nowMs: Long): Int {
        val ms = untilMs - nowMs
        if (ms <= 0) return 0
        return max(1L, (ms + 30_000) / 60_000).toInt()
    }

    /**
     * "SOS is on" bar: how long is left, in the app language. Zero parts are dropped ("1 h left", "45 min left",
     * "1 h 5 min left") and every number uses the language's own digits.
     */
    fun leftText(untilMs: Long, nowMs: Long, lang: String): String {
        val total = minutesLeft(untilMs, nowMs)
        val h = total / 60
        val m = total % 60
        val hh = localDigits(h, lang)
        val mm = localDigits(if (h > 0) m else total, lang)
        return when (lang.substringBefore('-')) {
            "fa" -> if (h == 0) "$mm دقیقه مانده" else if (m == 0) "$hh ساعت مانده" else "$hh ساعت و $mm دقیقه مانده"
            "ar" -> if (h == 0) "متبقٍ $mm دقيقة" else if (m == 0) "متبقٍ $hh س" else "متبقٍ $hh س $mm د"
            "ru" -> if (h == 0) "осталось $mm мин" else if (m == 0) "осталось $hh ч" else "осталось $hh ч $mm мин"
            "tr" -> if (h == 0) "$mm dk kaldı" else if (m == 0) "$hh sa kaldı" else "$hh sa $mm dk kaldı"
            else -> if (h == 0) "$mm min left" else if (m == 0) "$hh h left" else "$hh h $mm min left"
        }
    }

    // ── The hold and the countdown ────────────────────────────────────────────────────────────────────────────

    /** 0..1 while the button is held; a release before 1 sends nothing. */
    fun holdProgress(pressedAtMs: Long, nowMs: Long): Float = ((nowMs - pressedAtMs).coerceAtLeast(0).toFloat() / HOLD_MS).coerceIn(0f, 1f)

    fun holdComplete(pressedAtMs: Long, nowMs: Long): Boolean = nowMs - pressedAtMs >= HOLD_MS

    /** The big number: 5, 4, 3, 2, 1 and then 0 (time to send). */
    fun countdownLeft(startedAtMs: Long, nowMs: Long): Int =
        max(0, ceil(((startedAtMs + COUNTDOWN_SECONDS * 1000L) - nowMs) / 1000.0).toInt()).coerceAtMost(COUNTDOWN_SECONDS)

    fun countdownDone(startedAtMs: Long, nowMs: Long): Boolean = countdownLeft(startedAtMs, nowMs) == 0

    // ── Reading a message ─────────────────────────────────────────────────────────────────────────────────────

    /** Reads a decrypted body; null when it is not valid (so a bubble can say it cannot be shown). */
    fun parseBody(text: String?): SosBody? {
        if (text.isNullOrBlank()) return null
        val o = runCatching { json.parseToJsonElement(text) as? JsonObject }.getOrNull() ?: return null
        if ((o["v"] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull != 1) return null
        fun str(k: String) = (o[k] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull.orEmpty()
        return SosBody(str("kind"), str("note").take(MAX_NOTE), str("started_at"), str("phone").takeIf { it.length <= ContactLogic.MAX_FIELD }.orEmpty())
    }

    /** The card to draw: a request line, or the SOS in its state. An active SOS past its end time reads as ended. */
    fun card(body: SosBody?, state: SosState?, nowMs: Long): SosCard {
        if (body?.isRequest == true || state?.kind == "contact_request") {
            return SosCard.Request(state?.status?.takeIf { it.isNotEmpty() } ?: "waiting")
        }
        return when (state?.status) {
            "safe" -> SosCard.Safe
            "cancelled" -> SosCard.Cancelled
            "ended" -> SosCard.Ended
            else -> {
                val until = LocationLogic.parseInstantMs(state?.expiresAt)
                if (until != null && nowMs >= until) SosCard.Ended else SosCard.Active
            }
        }
    }

    /** True while the SOS is on: the person's phone is still sending and receivers can answer. */
    fun isActive(state: SosState?, nowMs: Long): Boolean = state != null && card(null, state, nowMs) == SosCard.Active

    /** The bar for my own SOS; null when none is on. Another hour fits while the total stays within 8 hours. */
    fun bar(state: SosState?, nowMs: Long): SosBar? {
        if (state == null || !isActive(state, nowMs)) return null
        val until = LocationLogic.parseInstantMs(state.expiresAt) ?: return null
        val start = LocationLogic.parseInstantMs(state.startedAt) ?: (until - HOUR_MS)
        return SosBar(until, canExtend = until - start + HOUR_MS <= MAX_DURATION_MS)
    }

    /** "mina, ali": the names the SOS goes to (accepted contacts only). */
    fun recipients(contacts: List<SosContact>): String = contacts.filter { it.accepted }.joinToString(", ") { it.username }

    /** An SOS can be sent only when at least one person agreed. */
    fun canSend(contacts: List<SosContact>): Boolean = contacts.any { it.accepted }

    /** The people who are coming, by name; ids that are not known are left out. */
    fun onTheWay(ids: List<String>, names: Map<String, String>, me: String): List<String> =
        ids.filter { it != me }.mapNotNull { names[it]?.takeIf { n -> n.isNotBlank() } }

    /**
     * Everyone who is coming, me first (as [you]); a known id shows its name, and only an id nobody could name shows
     * [someone].
     */
    fun comingNames(ids: List<String>, names: Map<String, String>, me: String, you: String, someone: String): List<String> {
        val all = ids.distinct()
        val ordered = if (me in all) listOf(me) + all.filter { it != me } else all
        return ordered.map { if (it == me) you else names[it]?.takeIf { n -> n.isNotBlank() } ?: someone }
    }

    fun iAmComing(state: SosState?, me: String): Boolean = state?.onMyWay?.contains(me) == true

    // ── Updates ───────────────────────────────────────────────────────────────────────────────────────────────

    /** Applies an `sos_update` to the loaded messages of one chat. */
    fun applyUpdate(messages: List<Message>, e: SosUpdateEvent): List<Message> =
        if (e.sosState == null) messages else messages.map { if (it.id == e.messageId) it.copy(sosState = e.sosState) else it }

    /**
     * Whether a new `sos` message should ring through mute: a real SOS (not a contact request) from someone who made me
     * their emergency contact and I agreed. The server flags the push the same way; this is the same rule for the socket.
     */
    fun ringsThroughMute(body: SosBody?, senderId: String, me: String, acceptedAskers: Set<String>): Boolean =
        body != null && !body.isRequest && senderId != me && senderId in acceptedAskers

    // ── Words and links ───────────────────────────────────────────────────────────────────────────────────────

    /** One line for the chat list, replies and notifications. */
    fun previewText(text: String?): String {
        val b = parseBody(text) ?: return "SOS"
        if (b.isRequest) return "Emergency contact request"
        return if (b.note.isNotBlank()) "SOS: ${b.note.replace('\n', ' ')}" else "SOS"
    }

    /** "within 15 m" for a position with an accuracy, empty without. */
    fun accuracyText(acc: Double?): String = acc?.takeIf { it > 0 }?.let { "Accurate to about ${min(it, 99_999.0).toInt()}\u00A0m" }.orEmpty()

    /** The number the Call button dials: the phone the person shared, else nothing (the emergency number is dialled from the send screen). */
    fun callUri(body: SosBody?): String? = body?.phone?.takeIf { it.isNotBlank() }?.let { ContactLogic.telUri(it) }

    /** The emergency number as a dial link, or null when none is set. */
    fun emergencyUri(number: String): String? = number.trim().takeIf { it.isNotEmpty() }?.let { ContactLogic.telUri(it) }

    /** Keeps a typed emergency number to digits, spaces, `+`, `-`, `*`, `#` and brackets, at most [MAX_NUMBER] characters. */
    fun cleanNumber(raw: String): String = raw.filter { it.isDigit() || it in " +-*#()" }.take(MAX_NUMBER)

    fun cleanNote(raw: String): String = raw.take(MAX_NOTE)

    /** Notification id of one SOS alert (stable per message, so a repeated delivery replaces it). */
    fun notificationId(messageId: String): Int = 300_000 + (messageId.hashCode() and 0xFFFF)
}
