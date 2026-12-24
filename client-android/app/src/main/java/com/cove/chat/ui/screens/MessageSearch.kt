package com.cove.chat.ui.screens

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.cove.chat.CoveApp
import com.cove.chat.crypto.CryptoManager
import com.cove.chat.data.model.HasKind
import com.cove.chat.data.model.HistoryIndexState
import com.cove.chat.data.model.HistorySource
import com.cove.chat.data.model.IndexedMessage
import com.cove.chat.data.model.Message
import com.cove.chat.data.model.PageResponse
import com.cove.chat.data.model.SCAN_PAGE_SIZE
import com.cove.chat.data.model.scanHistory
import com.cove.chat.data.local.ClientCache
import com.cove.chat.ui.components.foldForSearch
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.withContext

/** What the UI sees of a chat's on-device history index (see data/model/HistoryIndex.kt). */
class HistoryIndexView(
    /** Newest first; fills in while the scan runs. */
    val entries: List<IndexedMessage>,
    val scanning: Boolean,
    /** The start of the chat has been scanned. */
    val complete: Boolean,
    val failed: Boolean
)

/** The real source of a scan: the message history API and channel-key decryption (all on this device). */
private fun historySource(channelId: String): HistorySource = object : HistorySource {
    private val api = CoveApp.instance.apiClient
    override suspend fun fetchPage(cursor: String?): PageResponse<Message> =
        api.getMessages(channelId, SCAN_PAGE_SIZE, cursor).getOrThrow()
    override fun decrypt(message: Message): String = CryptoManager.decryptMessage(message.channelId, message.ciphertext, message.nonce)
}

/**
 * Scans the chat's history while [enabled] (cached entries show at once, only new messages are fetched) and returns
 * the index as it fills in. Bump [run] to scan again, which continues further back when the last run stopped at the
 * page cap.
 */
@Composable
fun rememberHistoryIndex(channelId: String, run: Int, enabled: Boolean = true): HistoryIndexView {
    var state by remember(channelId) { mutableStateOf(HistoryIndexState()) }
    var scanning by remember(channelId) { mutableStateOf(enabled) }
    var failed by remember(channelId) { mutableStateOf(false) }
    LaunchedEffect(channelId, run, enabled) {
        if (!enabled) return@LaunchedEffect
        scanning = true
        failed = false
        val job = currentCoroutineContext()[Job]
        try {
            withContext(Dispatchers.IO) {
                state = scanHistory(
                    historySource(channelId), ClientCache.historyStore(channelId),
                    isCancelled = { job?.isActive == false },
                    onProgress = { state = it }
                )
            }
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            failed = true
        } finally {
            scanning = false
        }
    }
    return HistoryIndexView(state.entries, scanning, state.complete, failed)
}

private val dateFormat: DateTimeFormatter = DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)
private val dateTimeFormat: DateTimeFormatter = DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)

/** A message time in the user's zone for a list row, or the raw text when it does not parse. */
internal fun formatSentAt(sentAt: String, withTime: Boolean): String = runCatching {
    val z = OffsetDateTime.parse(sentAt).atZoneSameInstant(ZoneId.systemDefault())
    (if (withTime) dateTimeFormat else dateFormat).format(z)
}.getOrDefault(sentAt)

/** A shortened one-line snippet of a message. */
internal fun snippet(text: String, max: Int = 160): String {
    val flat = text.replace(Regex("\\s+"), " ").trim()
    return if (flat.length > max) flat.take(max) + "…" else flat
}


/** A result's text split around the first match: show [match] highlighted between [before] and [after]. */
internal data class Snippet(val before: String, val match: String, val after: String)

private fun isMark(ch: Char): Boolean = Character.getType(ch).toByte().let {
    it == Character.NON_SPACING_MARK || it == Character.COMBINING_SPACING_MARK || it == Character.ENCLOSING_MARK
}

/**
 * One line of [text] around the first match of [query], matched the way the search matches (ignoring case, accents and
 * Arabic harakat), keeping about [lead] characters before it so the match stays visible when the row is clipped.
 * Without a match it is the whole line with an empty match.
 */
internal fun snippetAround(text: String, query: String, lead: Int = 24): Snippet {
    val flat = text.replace(Regex("\\s+"), " ").trim()
    val q = foldForSearch(query.trim())
    if (q.isEmpty()) return Snippet("", "", flat)

    // Fold one character at a time, remembering where each folded one came from, so the match maps back.
    val folded = StringBuilder()
    val origin = ArrayList<Int>()
    var offset = 0
    while (offset < flat.length) {
        val n = Character.charCount(flat.codePointAt(offset))
        val f = foldForSearch(flat.substring(offset, offset + n))
        repeat(f.length) { origin.add(offset) }
        folded.append(f)
        offset += n
    }
    val at = folded.indexOf(q)
    if (at < 0) return Snippet("", "", flat)

    val start = origin[at]
    var end = origin[at + q.length - 1]
    end += Character.charCount(flat.codePointAt(end))
    while (end < flat.length && isMark(flat[end])) end++

    var from = (start - lead).coerceAtLeast(0)
    if (from > 0 && Character.isLowSurrogate(flat[from])) from--
    return Snippet((if (from > 0) "…" else "") + flat.substring(from, start), flat.substring(start, end), flat.substring(end))
}

/**
 * The date of a result row: the time for today ([todayAt] is "Today, %s"), [yesterday], otherwise "Dec 18", with the
 * year when it is not this one. Empty when [sentAt] does not parse.
 */
internal fun searchRowDate(
    sentAt: String, today: LocalDate, zone: ZoneId, locale: Locale, yesterday: String, todayAt: String
): String {
    val at = runCatching { OffsetDateTime.parse(sentAt).atZoneSameInstant(zone) }.getOrNull() ?: return ""
    val day = at.toLocalDate()
    return when (day) {
        today -> todayAt.format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale).format(at))
        today.minusDays(1) -> yesterday
        else -> {
            val monthDay = if (locale.language == "en") "MMM d" else "d MMM"
            val year = if (day.year == today.year) "" else if (locale.language == "en") ", yyyy" else " yyyy"
            DateTimeFormatter.ofPattern(monthDay + year, locale).format(day)
        }
    }
}

internal fun kindLabel(k: HasKind) = when (k) { HasKind.Link -> "Link"; HasKind.File -> "File"; HasKind.Media -> "Media"; HasKind.Voice -> "Voice" }
