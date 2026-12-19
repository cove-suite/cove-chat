package com.cove.chat.location

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LocationLogicTest {
    @Test fun `parses a place and rejects broken bodies`() {
        val b = LocationLogic.parseBody("""{"lat":35.7,"lng":51.4,"acc":12,"name":"Cafe","address":"Street 1"}""")
        assertNotNull(b)
        assertEquals("Cafe", b!!.name)
        assertNull(b.liveUntil)
        assertNull(LocationLogic.parseBody("not json"))
        assertNull(LocationLogic.parseBody("""{"lat":91,"lng":0}"""))
        assertNull(LocationLogic.parseBody("""{"lat":0,"lng":181}"""))
        assertNull(LocationLogic.parseBody(null))
    }

    @Test fun `builds a body that parses back and rounds to six places`() {
        val s = LocationLogic.buildBody(35.12345678, 51.98765432, 8.0, "Home", "", null)!!
        val b = LocationLogic.parseBody(s)!!
        assertEquals(35.123457, b.lat, 1e-9)
        assertEquals(51.987654, b.lng, 1e-9)
        assertNull(LocationLogic.buildBody(200.0, 0.0))
    }

    @Test fun `a live body carries its end time`() {
        val s = LocationLogic.buildBody(1.0, 2.0, liveMs = 15 * 60_000L, nowMs = 1_000_000_000_000L)!!
        assertNotNull(LocationLogic.parseBody(s)!!.liveUntil)
    }

    @Test fun `throttle sends first, then respects interval, distance and heartbeat`() {
        assertTrue(LocationLogic.shouldSend(null, 0.0, 0.0, 0))
        val last = ThrottleState(0, 35.0, 51.0)
        assertFalse(LocationLogic.shouldSend(last, 36.0, 51.0, 5_000))
        assertFalse(LocationLogic.shouldSend(last, 35.0, 51.0, 20_000))
        assertTrue(LocationLogic.shouldSend(last, 35.001, 51.0, 20_000))
        assertTrue(LocationLogic.shouldSend(last, 35.0, 51.0, 60_000))
    }

    @Test fun `distance is about 111 km per degree of latitude`() {
        assertEquals(111_195.0, LocationLogic.distanceMeters(0.0, 0.0, 1.0, 0.0), 300.0)
    }

    @Test fun `project and unproject round trip`() {
        val (x, y) = LocationLogic.project(35.7, 51.4, 12)
        val (lat, lng) = LocationLogic.unproject(x, y, 12)
        assertEquals(35.7, lat, 1e-6)
        assertEquals(51.4, lng, 1e-6)
    }

    @Test fun `visible tiles cover the view and wrap the paths`() {
        val tiles = LocationLogic.visibleTiles(35.7, 51.4, 10, 400, 300)
        assertTrue(tiles.isNotEmpty())
        assertTrue(tiles.all { it.z == 10 && it.y in 0 until (1 shl 10) && it.x in 0 until (1 shl 10) })
        assertEquals("/api/maps/tiles/3/4/5.png", LocationLogic.tilePath(3, 4, 5))
    }

    @Test fun `view tells a place from live and ended`() {
        val place = LocationBody(1.0, 2.0)
        assertTrue(LocationLogic.view(place, null, 0, 0) is LiveView.Place)
        val until = "2026-12-18T12:00:00Z"
        val live = LocationBody(1.0, 2.0, liveUntil = until)
        val untilMs = LocationLogic.parseInstantMs(until)!!
        assertTrue(LocationLogic.view(live, null, untilMs - 60_000, untilMs - 30_000) is LiveView.Live)
        assertTrue(LocationLogic.view(live, null, untilMs - 60_000, untilMs + 1) is LiveView.Ended)
        val stopped = LiveState(3.0, 4.0, 0.0, "2026-12-18T11:30:00Z", until, true)
        val v = LocationLogic.view(live, stopped, 0, untilMs - 30_000)
        assertTrue(v is LiveView.Ended)
        assertEquals(3.0, (v as LiveView.Ended).lat, 0.0)
    }

    @Test fun `an event moves the position and an ended share stays ended`() {
        val first = LocationLogic.applyEvent(LiveState(until = "u"), LocationLiveEvent(lat = 5.0, lng = 6.0, updatedAt = "t1"))
        assertEquals(5.0, first.lat, 0.0)
        assertEquals("u", first.until)
        val ended = LocationLogic.applyEvent(first, LocationLiveEvent(lat = 5.0, lng = 6.0, ended = true))
        val later = LocationLogic.applyEvent(ended, LocationLiveEvent(lat = 7.0, lng = 8.0))
        assertTrue(later.ended)
    }

    @Test fun `time texts`() {
        assertEquals("42 min left", LocationLogic.leftText(42 * 60_000L, 0, "en"))
        assertEquals("1 h 5 min left", LocationLogic.leftText(65 * 60_000L, 0, "en"))
        assertEquals("1 h left", LocationLogic.leftText(60 * 60_000L, 0, "en"))
        assertEquals("8 h left", LocationLogic.leftText(480 * 60_000L, 0, "en"))
        assertEquals("۱ ساعت و ۵ دقیقه مانده", LocationLogic.leftText(65 * 60_000L, 0, "fa"))
        assertEquals("۴۵ دقیقه مانده", LocationLogic.leftText(45 * 60_000L, 0, "fa"))
        assertEquals("осталось 1 ч 5 мин", LocationLogic.leftText(65 * 60_000L, 0, "ru"))
        assertEquals("updated just now", LocationLogic.updatedText(0, 10_000))
        assertEquals("updated 5 min ago", LocationLogic.updatedText(0, 5 * 60_000L))
        assertEquals("updated 2 h ago", LocationLogic.updatedText(0, 2 * 3_600_000L))
    }

    @Test fun `links and coordinates`() {
        assertEquals("geo:35.700000,51.400000?q=35.700000,51.400000", LocationLogic.geoUri(35.7, 51.4))
        assertEquals("geo:1.000000,2.000000?q=1.000000,2.000000(Caf%C3%A9%20One)", LocationLogic.geoUri(1.0, 2.0, "Café One"))
        assertTrue(LocationLogic.osmUrl(1.0, 2.0).startsWith("https://www.openstreetmap.org/?mlat=1.000000&mlon=2.000000"))
        assertEquals("35.70000, 51.40000", LocationLogic.formatCoords(35.7, 51.4))
    }

    @Test fun `previews`() {
        assertEquals("📍 Location", LocationLogic.previewText("""{"lat":1,"lng":2}"""))
        assertEquals("📍 Location: Cafe", LocationLogic.previewText("""{"lat":1,"lng":2,"name":"Cafe"}"""))
        assertEquals("📍 Live location", LocationLogic.previewText("""{"lat":1,"lng":2,"live":{"until":"2026-12-18T12:00:00Z"}}"""))
    }

    @Test fun `short address drops the repeated name and keeps two parts`() {
        assertEquals("Bereketzade, Beyoglu", LocationLogic.shortAddress("Galata Tower", "Galata Tower, Bereketzade, Beyoglu, Istanbul, Turkey"))
        assertEquals("Main Street 4, Berlin", LocationLogic.shortAddress("Cafe", "Main Street 4, Berlin, Germany"))
        assertEquals("", LocationLogic.shortAddress("Cafe", null))
    }
}
