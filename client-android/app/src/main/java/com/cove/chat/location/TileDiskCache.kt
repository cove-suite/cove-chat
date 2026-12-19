package com.cove.chat.location

import java.io.File
import java.nio.ByteBuffer

/**
 * The tiles a phone keeps on disk: one file per tile under [root], capped at [capBytes] with the least recently used
 * evicted first. Each file starts with 12 bytes (when it was saved, in seconds, and how many seconds it stays fresh)
 * followed by the PNG, so a tile is one atomic write and the order of use survives a restart (the file's modification
 * time is bumped on every read). Keys are relative paths such as `ab12cd34/14/9123/6120.png`. Pure Kotlin on files,
 * so it is unit tested with a temporary directory.
 */
class TileDiskCache(
    private val root: File,
    private val capBytes: () -> Long,
    private val now: () -> Long = { System.currentTimeMillis() }
) {
    /** A stored tile and whether it is still inside the max age the server gave it. */
    class Stored(val png: ByteArray, val fresh: Boolean)

    private class Meta(var size: Long)

    // Access order: the eldest entry is the least recently used.
    private val index = LinkedHashMap<String, Meta>(64, 0.75f, true)
    private var total = 0L
    private var loaded = false

    private fun fileOf(key: String) = File(root, key)

    private fun load() {
        if (loaded) return
        loaded = true
        val files = ArrayList<Pair<String, File>>()
        root.walkTopDown().filter { it.isFile && it.name.endsWith(".png") }.forEach { files += it.relativeTo(root).invariantSeparatorsPath to it }
        files.sortBy { it.second.lastModified() }
        for ((key, f) in files) {
            index[key] = Meta(f.length())
            total += f.length()
        }
    }

    /** Reads a tile and marks it used. A tile past its max age comes back with `fresh` false. Null when absent. */
    @Synchronized
    fun get(key: String): Stored? {
        load()
        val meta = index[key] ?: return null
        val f = fileOf(key)
        val raw = runCatching { f.readBytes() }.getOrNull()
        if (raw == null || raw.size <= HEADER) {
            drop(key, meta)
            return null
        }
        val buf = ByteBuffer.wrap(raw, 0, HEADER)
        val savedSec = buf.long
        val maxAge = buf.int
        runCatching { f.setLastModified(now()) }
        return Stored(raw.copyOfRange(HEADER, raw.size), now() - savedSec * 1000 < maxAge * 1000L)
    }

    /** Whether a fresh copy is stored (the image is not read and the tile is not marked used). */
    @Synchronized
    fun hasFresh(key: String): Boolean {
        load()
        if (index[key] == null) return false
        val head = ByteArray(HEADER)
        val ok = runCatching { fileOf(key).inputStream().use { it.read(head) == HEADER } }.getOrDefault(false)
        if (!ok) return false
        val buf = ByteBuffer.wrap(head)
        return now() - buf.long * 1000 < buf.int * 1000L
    }

    /** Stores a tile, then removes the least recently used ones while the cache is over its cap. */
    @Synchronized
    fun put(key: String, png: ByteArray, maxAgeSec: Int) {
        load()
        val f = fileOf(key)
        val data = ByteBuffer.allocate(HEADER + png.size).putLong(now() / 1000).putInt(maxAgeSec).put(png).array()
        val ok = runCatching {
            f.parentFile?.mkdirs()
            val tmp = File(f.path + ".tmp")
            tmp.writeBytes(data)
            if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f) }
        }.isSuccess
        if (!ok) return
        index.remove(key)?.let { total -= it.size }
        index[key] = Meta(data.size.toLong())
        total += data.size
        evict(keep = key)
    }

    private fun evict(keep: String) {
        val cap = capBytes()
        val it = index.entries.iterator()
        while (total > cap && it.hasNext()) {
            val e = it.next()
            if (e.key == keep) continue
            total -= e.value.size
            fileOf(e.key).delete()
            it.remove()
        }
    }

    private fun drop(key: String, meta: Meta) {
        total -= meta.size
        index.remove(key)
        fileOf(key).delete()
    }

    /** Bytes and number of tiles stored. */
    @Synchronized
    fun usage(): Pair<Long, Int> { load(); return total to index.size }

    /** Removes every stored tile. */
    @Synchronized
    fun clear() {
        index.clear()
        total = 0
        loaded = true
        runCatching { root.deleteRecursively() }
    }

    private companion object { const val HEADER = 12 }
}
