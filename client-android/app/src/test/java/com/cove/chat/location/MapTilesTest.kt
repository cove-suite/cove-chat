package com.cove.chat.location

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class MapTilesTest {
    private val lat = 41.0256
    private val lng = 28.9744

    @Test fun `a fractional zoom draws the tiles of the lower level scaled up`() {
        assertEquals(14, LocationLogic.tileLevel(14.5))
        assertEquals(15, LocationLogic.tileLevel(15.0))
        val tiles = LocationLogic.tilePlacements(lat, lng, LocationLogic.PLACE_PREVIEW_ZOOM.toDouble(), 280, 110)
        assertTrue(tiles.all { it.z == 14 })
        // 256 * 2^0.5 is about 362
        assertTrue(tiles.all { kotlin.math.abs(it.size - 362) <= 1 })
        assertEquals(15.5f, LocationLogic.LIVE_PREVIEW_ZOOM)
    }

    @Test fun `tiles cover the viewport without gaps at fractional zooms`() {
        for (zoom in listOf(14.5, 15.5, 14.2)) {
            val tiles = LocationLogic.tilePlacements(lat, lng, zoom, 280, 110)
            assertTrue(tiles.minOf { it.left } <= 0)
            assertTrue(tiles.maxOf { it.left + it.size } >= 280)
            assertTrue(tiles.minOf { it.top } <= 0)
            assertTrue(tiles.maxOf { it.top + it.size } >= 110)
        }
        val row = LocationLogic.tilePlacements(10.0, 20.0, 14.5, 700, 300).let { all -> all.filter { it.y == all[0].y }.sortedBy { it.x } }
        for (i in 1 until row.size) assertEquals(row[i - 1].left + row[i - 1].size, row[i].left)
    }

    @Test fun `a ring adds the neighbours`() {
        val plain = LocationLogic.tilePlacements(lat, lng, 15.0, 280, 110)
        val ringed = LocationLogic.tilePlacements(lat, lng, 15.0, 280, 110, ring = 1)
        val cols = plain.map { it.x }.toSet().size
        val rows = plain.map { it.y }.toSet().size
        assertEquals((cols + 2) * (rows + 2), ringed.size)
    }

    @Test fun `prefetch never repeats a tile, skips the visible ones and stays under the cap`() {
        for ((zoom, w, h) in listOf(Triple(14.5, 280, 110), Triple(15.5, 360, 220), Triple(15.0, 640, 480), Triple(16.0, 1200, 800))) {
            val visible = LocationLogic.tilePlacements(lat, lng, zoom, w, h).map { TileRef(it.z, it.x, it.y) }.toSet()
            val list = LocationLogic.prefetchTiles(lat, lng, zoom, w, h)
            assertEquals(list.size, list.toSet().size)
            assertTrue(list.none { it in visible })
            assertTrue(list.isNotEmpty())
            assertTrue(list.size <= LocationLogic.MAX_PREFETCH_TILES)
        }
        assertTrue(LocationLogic.prefetchTiles(lat, lng, 14.5, 280, 110).size <= 25)
    }

    @Test fun `prefetch starts with what a one step zoom out shows`() {
        val list = LocationLogic.prefetchTiles(lat, lng, 15.0, 280, 200)
        val out = LocationLogic.tilePlacements(lat, lng, 14.0, 280, 200).map { TileRef(it.z, it.x, it.y) }
        assertEquals(out.toSet(), list.take(out.size).toSet())
        assertTrue(list.any { it.z == 13 })
        assertTrue(LocationLogic.prefetchTiles(lat, lng, 3.0, 300, 200).all { it.z >= LocationLogic.MIN_ZOOM })
    }

    @Test fun `parent fallback picks the nearest loaded ancestor and the piece that covers the child`() {
        val tile = TilePlacement(15, 19001, 12000, 40, 10, 256)
        assertNull(LocationLogic.parentFallback(tile) { false })
        val loaded = setOf(LocationLogic.tilePath(14, 9500, 6000), LocationLogic.tilePath(13, 4750, 3000))
        val p = LocationLogic.parentFallback(tile) { it in loaded }!!
        assertEquals(ParentTile(14, 9500, 6000, 1, 1, 0), p)
        val grand = LocationLogic.parentFallback(TilePlacement(15, 19003, 12002, 0, 0, 256)) { it == LocationLogic.tilePath(13, 4750, 3000) }!!
        assertEquals(ParentTile(13, 4750, 3000, 2, 3, 2), grand)
        assertNull(LocationLogic.parentFallback(tile, maxUp = 3) { it == LocationLogic.tilePath(11, 1187, 750) })
    }

    @Test fun `an area of two km up to zoom 16 is a few hundred tiles at most and is capped`() {
        val tiles = LocationLogic.areaTiles(lat, lng, 2.0, 10, 16)
        assertTrue(tiles.size in 30..400)
        assertEquals(10, tiles.first().z)
        assertEquals(16, tiles.last().z)
        assertTrue(tiles.zipWithNext().all { (a, b) -> b.z >= a.z })
        assertEquals(LocationLogic.MAX_AREA_TILES, LocationLogic.areaTiles(41.0, 29.0, 10.0, 10, 19).size)
        assertTrue(LocationLogic.areaTiles(0.0, 179.99, 5.0, 10, 12).all { it.x < (1 shl it.z) })
        assertTrue(LocationLogic.areaTiles(Double.NaN, 0.0, 2.0, 10, 16).isEmpty())
    }
}

class TileDiskCacheTest {
    @get:Rule val tmp = TemporaryFolder()

    private fun png(n: Int) = ByteArray(n) { 7 }
    private fun cache(cap: Long, clock: () -> Long = { 1_000_000L }) = TileDiskCache(File(tmp.root, "maps"), { cap }, clock)

    @Test fun `stores a tile and reads it back fresh, then stale after its max age`() {
        var now = 1_000_000L
        val c = cache(10_000) { now }
        c.put("ab/14/1/2.png", png(10), 60)
        assertTrue(c.get("ab/14/1/2.png")!!.fresh)
        assertEquals(10, c.get("ab/14/1/2.png")!!.png.size)
        assertTrue(c.hasFresh("ab/14/1/2.png"))
        now += 61_000
        assertFalse(c.get("ab/14/1/2.png")!!.fresh)
        assertFalse(c.hasFresh("ab/14/1/2.png"))
        assertNull(c.get("other/14/1/2.png"))
    }

    @Test fun `evicts the least recently used tiles over the cap and keeps the newest`() {
        val c = cache(3 * (12 + 100) + 10)
        c.put("a.png", png(100), 3600)
        c.put("b.png", png(100), 3600)
        assertNotNull(c.get("a.png")) // a is now newer than b
        c.put("c.png", png(100), 3600)
        c.put("d.png", png(100), 3600)
        assertNull(c.get("b.png"))
        assertNotNull(c.get("a.png"))
        assertNotNull(c.get("d.png"))
        val (bytes, count) = c.usage()
        assertEquals(3, count)
        assertEquals(3L * 112, bytes)
    }

    @Test fun `the order of use and the contents survive a restart and the cap still applies`() {
        val first = cache(10_000)
        first.put("a.png", png(100), 3600)
        first.put("b.png", png(100), 3600)
        val second = cache(112 + 5)
        assertEquals(2, second.usage().second)
        second.put("c.png", png(100), 3600)
        assertEquals(1, second.usage().second)
        assertNotNull(second.get("c.png"))
    }

    @Test fun `clear removes everything`() {
        val c = cache(10_000)
        c.put("a.png", png(10), 60)
        c.clear()
        assertEquals(0L to 0, c.usage())
        assertNull(c.get("a.png"))
    }
}
