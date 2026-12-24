package com.cove.chat.data.outbox

import com.cove.chat.data.model.FileMeta
import com.cove.chat.data.model.GroupFields
import com.cove.chat.data.model.MAX_PER_GROUP
import com.cove.chat.data.model.Message
import com.cove.chat.data.model.newGroupId
import com.cove.chat.ui.screens.MentionExtractor
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import java.util.UUID

/** One file chosen to be sent. [uri] is read when its upload starts. */
data class Picked(
    val id: String,
    val uri: String,
    val name: String,
    val mime: String,
    val size: Long,
    val asDocument: Boolean,
    val width: Int = 0,
    val height: Int = 0
)

/** A picture or video that can be a box of the grid. */
val Picked.isMedia: Boolean
    get() = !asDocument && (mime.startsWith("video/") || mime.startsWith("image/") && !mime.contains("svg"))

data class Planned(val group: Boolean, val items: List<Picked>)

/**
 * How picked files become messages. Sent as one message: pictures and videos first, then everything else, ten to a
 * message at most. Otherwise every file is its own message, in the order shown.
 */
fun planSend(picked: List<Picked>, asOne: Boolean): List<Planned> {
    if (!asOne) return picked.map { Planned(false, listOf(it)) }
    return listOf(picked.filter { it.isMedia }, picked.filterNot { it.isMedia })
        .flatMap { it.chunked(MAX_PER_GROUP) }
        .map { Planned(it.size > 1, it) }
}

/** The files that fit under [max] bytes, and the names of those that do not. */
fun splitTooLarge(picked: List<Picked>, max: Long): Pair<List<Picked>, List<String>> =
    picked.filter { it.size <= max } to picked.filter { it.size > max }.map { it.name }

/** [Sent] has left this device and waits for the server's copy. */
enum class SendStatus { Uploading, Sent, Failed }

data class OutItem(val picked: Picked, val pos: Int, val status: SendStatus = SendStatus.Uploading, val meta: FileMeta? = null) {
    val id: String get() = picked.id
}

/** Files on their way into one message (or one file sent on its own, without [groupId]). */
data class OutBatch(
    val id: String,
    val channelId: String,
    val groupId: String?,
    val caption: String,
    val createdAt: String,
    val items: List<OutItem>
) {
    val feedKey: String get() = "out-$id"
}

interface OutboxIo {
    /** Uploads the file and answers its message description. Throws when it could not. */
    suspend fun upload(channelId: String, picked: Picked, onProgress: (Float) -> Unit): FileMeta

    suspend fun send(channelId: String, meta: FileMeta, replyToId: String?, mentions: MentionExtractor.Result, group: GroupFields?): Boolean
}

/**
 * Sends picked files: two uploads at a time, and when those of a message have ended its parts go out in order. It runs
 * in the app's [scope], so leaving the chat does not stop it.
 */
class Outbox(
    private val scope: CoroutineScope,
    private val io: OutboxIo,
    private val echoMs: Long = 15_000,
    private val now: () -> String = { java.time.Instant.now().toString() }
) {
    /** What a retry needs to send an item as it would have gone out the first time. */
    private class Send(
        var groupId: String?,
        var size: Int,
        var caption: String,
        val mentions: MentionExtractor.Result,
        var replyToId: String?,
        var captionPos: Int = 0,
        var turned: Boolean = false,
        val uploads: MutableList<Job> = mutableListOf()
    )

    private val _batches = MutableStateFlow<List<OutBatch>>(emptyList())
    val batches: StateFlow<List<OutBatch>> = _batches.asStateFlow()

    /** 0..1 by item id; apart from [batches] so the message list is not rebuilt on every step. */
    private val _progress = MutableStateFlow<Map<String, Float>>(emptyMap())
    val progress: StateFlow<Map<String, Float>> = _progress.asStateFlow()

    private val sends = HashMap<String, Send>()
    private val turns = HashMap<String, Job>()
    private val slots = Semaphore(2)

    /** The row key a delivered single file had while it was on its way, so its row stays the same one. */
    private val aliases = java.util.concurrent.ConcurrentHashMap<String, String>()
    fun aliasOf(fileId: String): String? = aliases[fileId]
    val hasAliases: Boolean get() = aliases.isNotEmpty()

    /** Puts the files in the chat at once and sends them. */
    fun send(
        channelId: String,
        picked: List<Picked>,
        asOne: Boolean,
        caption: String = "",
        replyToId: String? = null,
        mentions: MentionExtractor.Result = MentionExtractor.Result.NONE
    ) {
        planSend(picked, asOne).forEachIndexed { n, planned ->
            val batch = OutBatch(
                id = UUID.randomUUID().toString(),
                channelId = channelId,
                groupId = if (planned.group) newGroupId() else null,
                caption = if (n == 0) caption.trim() else "",
                createdAt = now(),
                items = planned.items.mapIndexed { pos, p -> OutItem(p, pos) }
            )
            val send = Send(
                batch.groupId, batch.items.size, batch.caption,
                if (n == 0) mentions else MentionExtractor.Result.NONE, if (n == 0) replyToId else null
            )
            sends[batch.id] = send
            _batches.update { it + batch }
            batch.items.forEach { send.uploads += upload(channelId, batch.id, it.picked) }
            val previous = turns[channelId]
            turns[channelId] = scope.launch {
                previous?.join()
                while (send.uploads.any { it.isActive }) send.uploads.toList().joinAll()
                val ready = items(batch.id).filter { it.meta != null }
                // The number sent; a group needs two at least, so a lone survivor keeps room for the retried one.
                send.size = ready.size.coerceIn(2, MAX_PER_GROUP)
                send.captionPos = ready.firstOrNull()?.pos ?: 0
                send.turned = true
                for (item in ready) deliver(channelId, batch.id, item.id)
            }
        }
    }

    private fun items(batchId: String): List<OutItem> = _batches.value.firstOrNull { it.id == batchId }?.items.orEmpty()

    private fun item(batchId: String, itemId: String): OutItem? = items(batchId).firstOrNull { it.id == itemId }

    private fun patch(batchId: String, itemId: String, change: (OutItem) -> OutItem) = _batches.update { list ->
        list.map { b -> if (b.id != batchId) b else b.copy(items = b.items.map { if (it.id == itemId) change(it) else it }) }
    }

    private fun drop(batchId: String, itemId: String) {
        _batches.update { list ->
            list.mapNotNull { b ->
                if (b.id != batchId) b else b.copy(items = b.items.filterNot { it.id == itemId }).takeIf { it.items.isNotEmpty() }
            }
        }
        _progress.update { it - itemId }
    }

    private fun upload(channelId: String, batchId: String, picked: Picked): Job = scope.launch {
        slots.withPermit {
            try {
                val meta = io.upload(channelId, picked) { f -> _progress.update { it + (picked.id to f.coerceIn(0f, 1f)) } }
                patch(batchId, picked.id) { it.copy(meta = meta) }
                _progress.update { it + (picked.id to 1f) }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (_: Throwable) {
                patch(batchId, picked.id) { it.copy(status = SendStatus.Failed) }
            }
        }
    }

    private suspend fun deliver(channelId: String, batchId: String, itemId: String) {
        val send = sends[batchId] ?: return
        val item = item(batchId, itemId) ?: return
        val meta = item.meta ?: return
        val caption = send.caption.takeIf { it.isNotEmpty() && item.pos <= send.captionPos }
        val group = send.groupId?.let { GroupFields(it, item.pos, send.size) }
        patch(batchId, itemId) { it.copy(status = SendStatus.Sent) }
        val ok = runCatching {
            io.send(channelId, meta.copy(caption = caption), send.replyToId, if (caption != null) send.mentions else MentionExtractor.Result.NONE, group)
        }.getOrDefault(false)
        if (!ok) {
            patch(batchId, itemId) { it.copy(status = SendStatus.Failed) }
            return
        }
        // The reply belongs to the first message that goes out.
        send.replyToId = null
        scope.launch {
            delay(echoMs)
            if (item(batchId, itemId)?.status == SendStatus.Sent) patch(batchId, itemId) { it.copy(status = SendStatus.Failed) }
        }
    }

    /** Tries one failed file again, in its own place. */
    fun retry(itemId: String) {
        val batch = _batches.value.firstOrNull { b -> b.items.any { it.id == itemId } } ?: return
        val send = sends[batch.id] ?: return
        val item = batch.items.first { it.id == itemId }
        if (item.status != SendStatus.Failed) return
        patch(batch.id, itemId) { it.copy(status = SendStatus.Uploading) }
        val job = if (item.meta == null) upload(batch.channelId, batch.id, item.picked) else null
        if (job != null) send.uploads += job
        // Before the batch's turn it goes out with the others.
        if (send.turned) scope.launch {
            job?.join()
            deliver(batch.channelId, batch.id, itemId)
        }
    }

    /** Gives up on a failed file. */
    fun discard(itemId: String) {
        val batch = _batches.value.firstOrNull { b -> b.items.any { it.id == itemId && it.status == SendStatus.Failed } } ?: return
        drop(batch.id, itemId)
    }

    /** The server's copy of one of these files is here. */
    fun onEcho(channelId: String, fileId: String) {
        for (b in _batches.value) {
            if (b.channelId != channelId) continue
            val item = b.items.firstOrNull { it.meta?.fileId == fileId } ?: continue
            if (b.groupId == null) aliases[fileId] = b.feedKey
            drop(b.id, item.id)
        }
    }

    /** The server refused one part. A place that is taken means it had arrived; after an hour a file goes on its own. */
    fun onError(channelId: String, code: String, groupId: String?, pos: Int) {
        if (groupId.isNullOrEmpty()) return
        val batch = _batches.value.firstOrNull { it.channelId == channelId && it.groupId == groupId } ?: return
        val item = batch.items.firstOrNull { it.pos == pos } ?: return
        when (code) {
            "group_position_taken" -> drop(batch.id, item.id)
            "group_closed" -> {
                sends[batch.id]?.let { it.groupId = null; it.caption = "" }
                scope.launch { deliver(channelId, batch.id, item.id) }
            }
            else -> patch(batch.id, item.id) { it.copy(status = SendStatus.Failed) }
        }
    }

    fun clear() {
        _batches.value = emptyList()
        _progress.value = emptyMap()
        sends.clear()
        turns.clear()
        aliases.clear()
    }
}

/** One row of the chat: a message, or the files sent as one. */
data class FeedItem(
    /** Stays the same while files of a group arrive or are removed, and when a file on its way becomes a message. */
    val key: String,
    /** The anchor: the lowest of the files that is here; an empty stand-in while none has arrived. */
    val message: Message,
    /** The messages that are here, in sending order; empty while none has arrived. */
    val parts: List<Message>,
    /** The files of this row still on their way. */
    val batch: OutBatch? = null
) {
    val pending: Boolean get() = parts.isEmpty()
    operator fun contains(id: String?): Boolean = id != null && (message.id == id || parts.any { it.id == id })
}

/**
 * Turns a newest-first message list into rows: files with one (sender, group_id) become one row where the oldest of them
 * stands, and files still on their way are added to their row, or as new rows at the bottom.
 */
fun buildFeed(
    messages: List<Message>,
    batches: List<OutBatch>,
    me: String,
    fileIdOf: (Message) -> String?,
    /** Only worth asking while some file on its way has been delivered (it reads every own file message). */
    aliasOf: ((String) -> String?)? = null
): List<FeedItem> {
    val groups = messages.filter { it.groupKey() != null }.groupBy { it.groupKey()!! }
    val listed = if (batches.isEmpty()) emptySet() else
        messages.filter { it.type == "file" && it.senderId == me }.mapNotNullTo(HashSet()) { fileIdOf(it) }
    val waiting = HashMap<String, OutBatch>()
    val alone = ArrayList<FeedItem>()
    for (batch in batches) {
        val left = batch.items.filterNot { it.meta?.fileId in listed && it.meta != null }
        if (left.isEmpty()) continue
        val rest = if (left.size == batch.items.size) batch else batch.copy(items = left)
        val key = batch.groupId?.let { com.cove.chat.data.model.groupKeyOf(me, it) }
        if (key != null && key in groups) waiting[key] = rest
        else {
            val stand = Message(
                id = batch.feedKey, channelId = batch.channelId, senderId = me, type = "file", ciphertext = "", nonce = "",
                sentAt = batch.createdAt, groupId = batch.groupId, groupSize = if (batch.groupId != null) batch.items.size else 0
            )
            alone.add(FeedItem(key ?: batch.feedKey, stand, emptyList(), rest))
        }
    }
    val rows = ArrayList<FeedItem>(messages.size + alone.size)
    val placed = HashSet<String>()
    // From the oldest end, so that a group stands where its first file does.
    for (i in messages.indices.reversed()) {
        val m = messages[i]
        val key = m.groupKey()
        if (key == null) {
            val alias = if (aliasOf != null && m.type == "file" && m.senderId == me) fileIdOf(m)?.let(aliasOf) else null
            rows.add(FeedItem(alias ?: m.id, m, listOf(m)))
        } else if (placed.add(key)) {
            val parts = groups.getValue(key).sortedWith(compareBy<Message>({ it.groupPos }, { it.id }))
            rows.add(FeedItem(key, parts.first(), parts, waiting[key]))
        }
    }
    rows.reverse()
    return if (alone.isEmpty()) rows else alone.asReversed() + rows
}

private fun Message.groupKey(): String? =
    if (type == "file" && !groupId.isNullOrEmpty() && groupSize >= 2) com.cove.chat.data.model.groupKeyOf(senderId, groupId) else null
