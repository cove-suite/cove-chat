package com.cove.chat.data.model

/*
 * Several files sent together (capability "message_groups"): each stays a normal `file` message and carries
 * group_id, group_pos and group_size. Contract: docs/api-standard.md. Pure, so it is unit-tested directly.
 */

const val MAX_PER_GROUP = 10

data class GroupFields(val id: String, val pos: Int, val size: Int)

val Message.isGrouped: Boolean get() = type == "file" && !groupId.isNullOrEmpty() && groupSize >= 2

fun groupKeyOf(senderId: String, groupId: String): String = "grp-$senderId-$groupId"

val Message.groupKey: String? get() = if (isGrouped) groupKeyOf(senderId, groupId!!) else null

private val GROUP_ID_CHARS = ('a'..'z') + ('A'..'Z') + ('0'..'9')

fun newGroupId(): String = (1..22).map { GROUP_ID_CHARS.random() }.joinToString("")

/** The parts of [m]'s group among [messages], in sending order (the first is the anchor); [m] alone when not grouped. */
fun partsOf(messages: List<Message>, m: Message): List<Message> {
    val key = m.groupKey ?: return listOf(m)
    return messages.filter { it.channelId == m.channelId && it.groupKey == key }.sortedWith(compareBy<Message>({ it.groupPos }, { it.id }))
        .ifEmpty { listOf(m) }
}

/**
 * Group fields for copies of [messages] sent to another chat: those that are one message stay one under a new id.
 * The answer is in the order of [messages]; null for a message that goes on its own.
 */
fun regroup(messages: List<Message>, newId: () -> String = ::newGroupId): List<GroupFields?> {
    val groups = messages.filter { it.isGrouped }.groupBy { it.groupKey }
        .mapValues { (_, list) -> list.sortedBy { it.groupPos } }
    val ids = HashMap<String, String>()
    return messages.map { m ->
        val list = m.groupKey?.let { groups[it] }
        if (list == null || list.size < 2) null
        else GroupFields(ids.getOrPut(m.groupKey!!) { newId() }, list.indexOfFirst { it.id == m.id } % MAX_PER_GROUP, minOf(MAX_PER_GROUP, list.size))
    }
}

/** The newest [units] messages of [oldestFirst], where the parts of a group count as one (the server counts unread so). */
fun lastUnits(oldestFirst: List<Message>, units: Int): List<Message> {
    val seen = HashSet<String>()
    var from = oldestFirst.size
    while (from > 0) {
        val key = oldestFirst[from - 1].groupKey ?: oldestFirst[from - 1].id
        if (key !in seen && seen.size >= units) break
        seen.add(key)
        from--
    }
    return oldestFirst.subList(from, oldestFirst.size)
}

/** The newest [max] of [newestFirst], made longer so that no group is cut. */
fun pageKeepingGroups(newestFirst: List<Message>, max: Int): List<Message> {
    if (newestFirst.size <= max) return newestFirst
    var to = max
    val keys = newestFirst.take(max).mapNotNull { it.groupKey }.toSet()
    while (to < newestFirst.size && newestFirst[to].groupKey.let { it != null && it in keys }) to++
    return newestFirst.take(to)
}

/**
 * The parts of recently seen groups, so that a preview or a notification can name the whole group when it only has one
 * of its messages in hand. Kept in memory only.
 */
object GroupMemory {
    private const val MAX_GROUPS = 100
    private val groups = object : LinkedHashMap<String, MutableMap<String, Message>>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, MutableMap<String, Message>>) = size > MAX_GROUPS
    }

    private fun key(m: Message) = m.channelId + "/" + m.groupKey

    @Synchronized fun note(m: Message) {
        if (m.isGrouped) groups.getOrPut(key(m)) { LinkedHashMap() }[m.id] = m
    }

    /** The known parts of [m]'s group in sending order, [m] among them. */
    @Synchronized fun parts(m: Message): List<Message> {
        note(m)
        return if (!m.isGrouped) listOf(m) else groups[key(m)]!!.values.sortedWith(compareBy<Message>({ it.groupPos }, { it.id }))
    }

    /** The parts of the group of [channelId] that holds the message with [nonce] (a chat list's last message). */
    @Synchronized fun partsByNonce(channelId: String, nonce: String): List<Message>? =
        groups.entries.firstOrNull { (k, v) -> k.startsWith("$channelId/") && v.values.any { it.nonce == nonce } }
            ?.value?.values?.sortedWith(compareBy<Message>({ it.groupPos }, { it.id }))

    @Synchronized fun remove(messageId: String) {
        groups.values.forEach { it.remove(messageId) }
    }

    @Synchronized fun clear() = groups.clear()
}

/** One box of the grid, in the same unit as the width given. */
data class AlbumBox(val x: Float, val y: Float, val w: Float, val h: Float)

data class AlbumGrid(val boxes: List<AlbumBox>, val height: Float)

/** Pictures per row by count (docs/album-layout-cases.json; the same as the web). */
private val ALBUM_ROWS: Map<Int, List<Int>> = mapOf(
    1 to listOf(1), 2 to listOf(2), 3 to listOf(1, 2), 4 to listOf(1, 3), 5 to listOf(2, 3), 6 to listOf(3, 3),
    7 to listOf(2, 2, 3), 8 to listOf(2, 3, 3), 9 to listOf(3, 3, 3), 10 to listOf(3, 3, 4)
)

/**
 * Where each picture of a group goes in a grid [width] wide. Rows fill the width; a row's height comes from the shapes
 * of its pictures, kept between bounds, and a picture is cropped to fill its box. [ratios] are width to height; an
 * unknown shape (0 or less) counts as square.
 */
fun albumLayout(width: Float, ratios: List<Float>, gap: Float = 3f): AlbumGrid {
    val boxes = ArrayList<AlbumBox>(ratios.size)
    var y = 0f
    var i = 0
    for (count in ALBUM_ROWS[minOf(MAX_PER_GROUP, ratios.size)].orEmpty()) {
        val row = ratios.subList(i, i + count).map { if (it > 0f && it.isFinite()) it else 1f }
        val sum = row.sum()
        val free = width - gap * (row.size - 1)
        val h = minOf(maxOf(free / sum, 0.24f * width), (if (row.size == 1) 0.52f else 0.42f) * width)
        var x = 0f
        for (r in row) {
            val w = free * r / sum
            boxes.add(AlbumBox(x, y, w, h))
            x += w + gap
        }
        y += h + gap
        i += count
    }
    return AlbumGrid(boxes, maxOf(0f, y - gap))
}

/** The box under ([x], [y]), or -1. */
fun boxAt(boxes: List<AlbumBox>, x: Float, y: Float): Int = boxes.indexOfFirst { x >= it.x && x < it.x + it.w && y >= it.y && y < it.y + it.h }

fun <T> List<T>.moved(from: Int, to: Int): List<T> =
    if (from !in indices || to !in indices || from == to) this else toMutableList().apply { add(to, removeAt(from)) }
