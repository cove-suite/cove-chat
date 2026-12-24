package com.cove.chat.data.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters
import java.util.Locale

/** One waiting reminder. The message text is never stored, only where the message is. */
@Serializable
data class Reminder(
    val id: String,
    @SerialName("channel_id") val channelId: String,
    @SerialName("message_id") val messageId: String,
    @SerialName("remind_at") val remindAt: String = "",
    @SerialName("created_at") val createdAt: String = ""
)

/** Body of `POST /api/me/reminders`. */
@Serializable
data class ReminderRequest(
    @SerialName("channel_id") val channelId: String,
    @SerialName("message_id") val messageId: String,
    @SerialName("remind_at") val remindAt: String
)

/** Body of `PATCH /api/me/reminders/{id}`. */
@Serializable
data class ReminderPatch(@SerialName("remind_at") val remindAt: String)

/** The decrypted body of a `reminder` message: which message it is about. */
@Serializable
data class ReminderTarget(
    @SerialName("channel_id") val channelId: String = "",
    @SerialName("message_id") val messageId: String = ""
)

enum class ReminderKind { InOneHour, ThisEvening, TomorrowMorning, NextMonday }

data class ReminderChoice(val kind: ReminderKind, val epochMillis: Long)

/** What became of looking for the quoted message. */
sealed interface ReminderLookup {
    data class Found(val message: Message) : ReminderLookup

    /** Deleted, cleared away, or in a chat I am no longer in. */
    data object Gone : ReminderLookup

    /** The server could not be asked. */
    data object Failed : ReminderLookup
}

/** Pure reminder logic, free of Android types so it is unit-tested directly. */
object ReminderLogic {
    private val json = Json { ignoreUnknownKeys = true }

    /** The quick choices at [now]; "This evening" is left out from 17:00 on. */
    fun choices(now: ZonedDateTime): List<ReminderChoice> {
        fun at(z: ZonedDateTime) = z.toInstant().toEpochMilli()
        val today = now.toLocalDate()
        val zone = now.zone
        return buildList {
            add(ReminderChoice(ReminderKind.InOneHour, at(now.plusHours(1))))
            if (now.toLocalTime().isBefore(LocalTime.of(17, 0))) add(ReminderChoice(ReminderKind.ThisEvening, at(today.atTime(18, 0).atZone(zone))))
            add(ReminderChoice(ReminderKind.TomorrowMorning, at(today.plusDays(1).atTime(9, 0).atZone(zone))))
            add(ReminderChoice(ReminderKind.NextMonday, at(today.with(TemporalAdjusters.next(DayOfWeek.MONDAY)).atTime(9, 0).atZone(zone))))
        }
    }

    /** The clock time of [epochMillis] in the app language [lang]. */
    fun clock(epochMillis: Long, lang: String, zone: ZoneId): String =
        DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(Locale.forLanguageTag(lang))
            .format(Instant.ofEpochMilli(epochMillis).atZone(zone))

    /** "Today, 18:00", "Tomorrow, 09:00", "Friday, 18:00" within a week, else the date; [tr] translates the two words. */
    fun whenLabel(epochMillis: Long, nowMillis: Long, lang: String, zone: ZoneId, tr: (String) -> String): String {
        val locale = Locale.forLanguageTag(lang)
        val day = Instant.ofEpochMilli(epochMillis).atZone(zone).toLocalDate()
        val today = Instant.ofEpochMilli(nowMillis).atZone(zone).toLocalDate()
        val dayText = when (ChronoUnit.DAYS.between(today, day)) {
            0L -> tr("Today")
            1L -> tr("Tomorrow")
            in 2L..6L -> DateTimeFormatter.ofPattern("EEEE", locale).format(day)
            else -> DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale).format(day)
        }
        return dayText + (if (lang == "fa" || lang == "ar") "، " else ", ") + clock(epochMillis, lang, zone)
    }

    fun parseBody(plain: String): ReminderTarget? =
        runCatching { json.decodeFromString<ReminderTarget>(plain) }.getOrNull()
            ?.takeIf { it.channelId.isNotBlank() && it.messageId.isNotBlank() }

    fun timeMillis(r: Reminder): Long? = ScheduledLogic.parseMillis(r.remindAt)

    /** Soonest first; an unreadable time sorts last. */
    fun sorted(items: List<Reminder>): List<Reminder> =
        items.sortedWith(compareBy<Reminder> { timeMillis(it) ?: Long.MAX_VALUE }.thenBy { it.id })

    /** The list with [r] in it: a message has one waiting reminder, so setting it again moves it. */
    fun upsert(items: List<Reminder>, r: Reminder): List<Reminder> =
        sorted(items.filterNot { it.id == r.id || it.messageId == r.messageId } + r)

    /** A reminder is my own message, and still has to notify me. */
    fun notifies(type: String, senderId: String, me: String?): Boolean = type == "reminder" || senderId != me

    /** The answer for one message: [isGone] says whether a failure means it is not there for me any more. */
    fun lookup(result: Result<Message>, isGone: (Throwable) -> Boolean): ReminderLookup = result.fold(
        onSuccess = { ReminderLookup.Found(it) },
        onFailure = { if (isGone(it)) ReminderLookup.Gone else ReminderLookup.Failed }
    )
}
