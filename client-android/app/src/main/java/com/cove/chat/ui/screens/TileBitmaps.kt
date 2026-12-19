package com.cove.chat.ui.screens

import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import com.cove.chat.CoveApp
import com.cove.chat.location.LocationLogic
import com.cove.chat.location.TileDiskCache
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * Map tiles are fetched through the server's proxy with the session and kept in three places: decoded in memory, on disk
 * under `cacheDir/maps` (capped at the size chosen in Settings > Data & Storage, least recently used evicted first,
 * refreshed after the server's `cache_days`), and on the server. Tiles on screen load first; neighbours and the
 * zoom-out levels are prefetched quietly, a few at a time, once nothing on screen is still loading.
 */
internal object TileBitmaps {
    private const val PREFETCH_PARALLEL = 3
    /** Pause after each tile kept for offline, per worker: about 12 tiles per second at most. */
    private const val KEEP_PAUSE_MS = 250L

    private val memory = LruCache<String, ImageBitmap>(400)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val inflight = ConcurrentHashMap<String, Deferred<ImageBitmap?>>()
    private val visibleLoading = AtomicInteger(0)
    private val prefetchGate = Semaphore(PREFETCH_PARALLEL)

    /** Bumped whenever a tile lands in memory, so maps redraw (a stand-in is replaced by the real tile). */
    val version = mutableIntStateOf(0)

    @Volatile private var disk: TileDiskCache? = null

    private fun disk(): TileDiskCache {
        disk?.let { return it }
        val app = CoveApp.instance
        return synchronized(this) {
            disk ?: TileDiskCache(File(app.cacheDir, "maps"), { app.preferencesManager.mapsCacheMb * 1024L * 1024L }).also { disk = it }
        }
    }

    /** `<server>/<z>/<x>/<y>.png`: tiles of different servers never mix. */
    private fun keyOf(path: String): String {
        val server = CoveApp.instance.preferencesManager.serverUrl
        val h = MessageDigest.getInstance("SHA-1").digest(server.toByteArray()).take(4).joinToString("") { "%02x".format(it) }
        return h + path.removePrefix("/api/maps/tiles")
    }

    /** A tile already in memory, without loading anything. */
    fun peek(path: String): ImageBitmap? = synchronized(memory) { memory.get(path) }

    private fun remember(path: String, bmp: ImageBitmap) {
        synchronized(memory) { memory.put(path, bmp) }
        version.intValue++
    }

    private fun decode(bytes: ByteArray): ImageBitmap? = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()

    private suspend fun fetchOnce(path: String): ImageBitmap? {
        val key = keyOf(path)
        val cache = disk()
        var stale: ByteArray? = null
        runCatching { cache.get(key) }.getOrNull()?.let { stored ->
            if (stored.fresh) decode(stored.png)?.let { remember(path, it); return it }
            stale = stored.png
        }
        val net = CoveApp.instance.apiClient.getTile(path).getOrNull()
        if (net != null) {
            val bmp = decode(net.bytes)
            if (bmp != null) {
                runCatching { cache.put(key, net.bytes, net.maxAgeSec) }
                remember(path, bmp)
                return bmp
            }
        }
        // The server or the network is out of reach: an expired copy is better than a hole.
        return stale?.let { decode(it) }?.also { remember(path, it) }
    }

    private fun fetch(path: String): Deferred<ImageBitmap?> {
        inflight[path]?.let { return it }
        val d = scope.async(start = CoroutineStart.LAZY) { try { fetchOnce(path) } finally { inflight.remove(path) } }
        val prev = inflight.putIfAbsent(path, d)
        if (prev != null) { d.cancel(); return prev }
        d.start()
        return d
    }

    /** Loads a tile that is on screen (memory, then disk, then the server). Requests for one tile share one download. */
    suspend fun load(path: String): ImageBitmap? {
        peek(path)?.let { return it }
        visibleLoading.incrementAndGet()
        try { return fetch(path).await() } finally { visibleLoading.decrementAndGet() }
    }

    private suspend fun waitForVisible() { while (visibleLoading.get() > 0) delay(80) }

    /** Loads a tile ahead of time: after the visible ones, a few at a time. Cancelled with the map that asked. */
    suspend fun prefetch(path: String) {
        if (peek(path) != null) return
        waitForVisible()
        prefetchGate.withPermit { if (peek(path) == null) fetch(path).await() }
    }

    /** Stores a tile on disk only (the offline area); slow on purpose. */
    suspend fun keep(path: String) {
        val key = keyOf(path)
        val cache = disk()
        if (cache.hasFresh(key)) return
        waitForVisible()
        prefetchGate.withPermit {
            val net = CoveApp.instance.apiClient.getTile(path).getOrNull()
            if (net != null) cache.put(key, net.bytes, net.maxAgeSec)
            delay(KEEP_PAUSE_MS)
        }
    }

    /** Bytes and tiles on disk (Settings > Data & Storage). */
    fun usage(): Pair<Long, Int> = disk().usage()

    /** Removes the tiles from disk and memory. */
    fun clear() {
        disk().clear()
        clearMemory()
    }

    fun clearMemory() {
        synchronized(memory) { memory.evictAll() }
        version.intValue++
    }

    /** Whether a tile is in memory (the parent stand-in check). */
    fun has(path: String): Boolean = peek(path) != null
}

/**
 * Called when the map of a shared place or SOS comes on screen. With the server's `area_cache` on it tells the server
 * about the place (so it warms its own cache) and, when "Keep maps for offline" is on, keeps the area's tiles on this
 * phone too: the radius and zoom range are the server's. Each area is handled once per run. With the server's setting
 * off nothing happens: warming whole areas is for servers with their own tile host.
 */
internal object AreaKeeper {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val noted = ConcurrentHashMap.newKeySet<String>()
    private val kept = ConcurrentHashMap.newKeySet<String>()

    fun note(lat: Double, lng: Double) {
        val app = CoveApp.instance
        val area = app.serverFeatures.mapsArea.value
        if (!area.enabled || lat.isNaN() || lng.isNaN()) return
        val n = (1 shl 12).toDouble()
        val key = "${Math.floor((lng + 180) / 360 * n)}/${Math.floor((lat + 90) / 180 * n)}/${area.radiusKm}/${area.maxZoom}"
        if (noted.add(key)) scope.async { app.apiClient.noteMapArea(lat, lng) }
        if (!app.preferencesManager.mapsOffline || !kept.add(key)) return
        scope.async {
            for (t in LocationLogic.areaTiles(lat, lng, area.radiusKm.toDouble(), LocationLogic.AREA_MIN_ZOOM, area.maxZoom)) {
                if (!app.preferencesManager.mapsOffline) break
                runCatching { TileBitmaps.keep(LocationLogic.tilePath(t.z, t.x, t.y)) }
            }
        }
    }

    fun reset() { noted.clear(); kept.clear() }
}
