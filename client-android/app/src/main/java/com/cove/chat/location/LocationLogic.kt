package com.cove.chat.location

import java.net.URLEncoder
import java.time.Instant
import kotlin.math.PI
import kotlin.math.asin
import kotlin.math.atan
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put

/** Location messages: the body, tile maths, the live-share throttle and map links. Pure, so it is unit tested. */
object LocationLogic {
    const val MAX_NAME = 200
    const val MAX_ADDRESS = 300
    const val MAX_ACCURACY_M = 100_000.0
    const val TILE_SIZE = 256
    const val MIN_ZOOM = 2
    const val MAX_ZOOM = 18

    /** Live share lengths offered by the picker. */
    val LIVE_DURATIONS_MS = listOf(15 * 60_000L, 60 * 60_000L, 8 * 60 * 60_000L)

    /** A live location sends at most every 10 s, only after moving more than 15 m, or as a 60 s heartbeat. */
    const val LIVE_MIN_INTERVAL_MS = 10_000L
    const val LIVE_MIN_MOVE_M = 15.0
    const val LIVE_HEARTBEAT_MS = 60_000L

    fun validLatLng(lat: Double, lng: Double): Boolean =
        lat.isFinite() && lng.isFinite() && kotlin.math.abs(lat) <= 90.0 && kotlin.math.abs(lng) <= 180.0

    // ── Body ───────────────────────────────────────────────────────────────────────────────────────────────────

    /** Reads a decrypted body; null when it is not a valid location (so a bubble can say it cannot be shown). */
    fun parseBody(text: String?): LocationBody? {
        if (text.isNullOrBlank()) return null
        val o = runCatching { Json.parseToJsonElement(text) as? JsonObject }.getOrNull() ?: return null
        val lat = (o["lat"] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull ?: return null
        val lng = (o["lng"] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull ?: return null
        if (!validLatLng(lat, lng)) return null
        val acc = (o["acc"] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull?.takeIf { it > 0 && it <= MAX_ACCURACY_M } ?: 0.0
        val name = (o["name"] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull.orEmpty()
        val address = (o["address"] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull.orEmpty()
        val until = ((o["live"] as? JsonObject)?.get("until") as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
            ?.takeIf { parseInstantMs(it) != null }
        return LocationBody(lat, lng, acc, name, address, until)
    }

    /** Builds the JSON to encrypt and send; coordinates are rounded to 6 decimals and text cut to the server limits. */
    fun buildBody(lat: Double, lng: Double, acc: Double = 0.0, name: String = "", address: String = "", liveMs: Long? = null, nowMs: Long = System.currentTimeMillis()): String? {
        if (!validLatLng(lat, lng)) return null
        val obj = buildJsonObject {
            put("v", 1)
            put("lat", round6(lat))
            put("lng", round6(lng))
            if (acc > 0) put("acc", min(acc.roundToInt().toDouble(), MAX_ACCURACY_M).toLong())
            name.trim().takeIf { it.isNotEmpty() }?.let { put("name", cut(it, MAX_NAME)) }
            address.trim().takeIf { it.isNotEmpty() }?.let { put("address", cut(it, MAX_ADDRESS)) }
            if (liveMs != null) put("live", buildJsonObject { put("until", Instant.ofEpochMilli(nowMs + liveMs).toString()) })
        }
        return obj.toString()
    }

    private fun round6(n: Double): Double = Math.round(n * 1e6) / 1e6

    /** Cuts to [max] characters (code points), not UTF-16 units. */
    private fun cut(s: String, max: Int): String {
        val cps = s.codePointCount(0, s.length)
        return if (cps <= max) s else s.substring(0, s.offsetByCodePoints(0, max))
    }

    fun parseInstantMs(s: String?): Long? = s?.takeIf { it.isNotBlank() }?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() }

    // ── What to draw ───────────────────────────────────────────────────────────────────────────────────────────

    /** A place, a share still running, or one that has ended, from the body and the latest known state. */
    fun view(body: LocationBody, state: LiveState?, sentAtMs: Long, nowMs: Long): LiveView {
        val bodyUntil = parseInstantMs(body.liveUntil) ?: return LiveView.Place
        val untilMs = parseInstantMs(state?.until) ?: bodyUntil
        val lat = state?.lat ?: body.lat
        val lng = state?.lng ?: body.lng
        val updated = parseInstantMs(state?.updatedAt) ?: sentAtMs
        if (state?.ended == true || nowMs >= untilMs) return LiveView.Ended(lat, lng, updated)
        return LiveView.Live(lat, lng, state?.acc?.takeIf { it > 0 } ?: body.acc, updated, untilMs)
    }

    /** Applies a `location_live` event to the previous state (the end time is kept; an ended share stays ended). */
    fun applyEvent(prev: LiveState?, e: LocationLiveEvent): LiveState =
        LiveState(e.lat, e.lng, e.acc, e.updatedAt, prev?.until.orEmpty(), e.ended || prev?.ended == true)

    fun minutesLeft(untilMs: Long, nowMs: Long): Int = max(0L, (untilMs - nowMs + 59_999) / 60_000).toInt()

    fun secondsAgo(atMs: Long, nowMs: Long): Long = max(0L, (nowMs - atMs) / 1000)

    /** "42 min left" / "1 h 5 min left" (translated by the patterns in I18nLocation). */
    fun leftText(untilMs: Long, nowMs: Long): String {
        val m = minutesLeft(untilMs, nowMs)
        return if (m >= 60) "${m / 60} h ${m % 60} min left" else "$m min left"
    }

    /** "updated just now" / "updated 5 min ago" / "updated 2 h ago". */
    fun updatedText(atMs: Long, nowMs: Long): String {
        val s = secondsAgo(atMs, nowMs)
        if (s < 60) return "updated just now"
        val m = s / 60
        return if (m < 60) "updated $m min ago" else "updated ${m / 60} h ago"
    }

    // ── Distance and throttle ──────────────────────────────────────────────────────────────────────────────────

    fun distanceMeters(aLat: Double, aLng: Double, bLat: Double, bLng: Double): Double {
        val r = 6371008.8
        val rad = PI / 180
        val dLat = (bLat - aLat) * rad
        val dLng = (bLng - aLng) * rad
        val h = sin(dLat / 2).pow(2) + cos(aLat * rad) * cos(bLat * rad) * sin(dLng / 2).pow(2)
        return 2 * r * asin(min(1.0, sqrt(h)))
    }

    /** Whether to send this reading: the first one always; never within 10 s; then on a move over 15 m or after 60 s. */
    fun shouldSend(last: ThrottleState?, lat: Double, lng: Double, nowMs: Long): Boolean {
        if (last == null) return true
        val elapsed = nowMs - last.lastAtMs
        if (elapsed < LIVE_MIN_INTERVAL_MS) return false
        if (elapsed >= LIVE_HEARTBEAT_MS) return true
        return distanceMeters(last.lastLat, last.lastLng, lat, lng) > LIVE_MIN_MOVE_M
    }

    // ── Tile maths (Web Mercator, 256 px tiles) ────────────────────────────────────────────────────────────────

    /** World pixels (x, y) of a position at [zoom]. */
    fun project(lat: Double, lng: Double, zoom: Int): Pair<Double, Double> {
        val scale = TILE_SIZE * 2.0.pow(zoom)
        val s = sin(lat.coerceIn(-85.0511, 85.0511) * PI / 180)
        return Pair((lng + 180) / 360 * scale, (0.5 - ln((1 + s) / (1 - s)) / (4 * PI)) * scale)
    }

    /** The inverse of [project]: (lat, lng). */
    fun unproject(x: Double, y: Double, zoom: Int): Pair<Double, Double> {
        val scale = TILE_SIZE * 2.0.pow(zoom)
        val lng = x / scale * 360 - 180
        val n = PI - 2 * PI * y / scale
        val lat = 180 / PI * atan(0.5 * (exp(n) - exp(-n)))
        return Pair(lat, ((lng + 180) % 360 + 360) % 360 - 180)
    }

    /** The tiles covering a viewport centred on a position; x wraps at the date line, tiles beyond the poles are left out. */
    fun visibleTiles(centerLat: Double, centerLng: Double, zoom: Int, width: Int, height: Int): List<TilePlacement> {
        val (cx, cy) = project(centerLat, centerLng, zoom)
        val ox = cx - width / 2.0
        val oy = cy - height / 2.0
        val n = 1 shl zoom
        val x0 = floor(ox / TILE_SIZE).toInt()
        val x1 = floor((ox + width - 1) / TILE_SIZE).toInt()
        val y0 = floor(oy / TILE_SIZE).toInt()
        val y1 = floor((oy + height - 1) / TILE_SIZE).toInt()
        val out = ArrayList<TilePlacement>()
        for (ty in y0..y1) {
            if (ty < 0 || ty >= n) continue
            for (tx in x0..x1) {
                out += TilePlacement(zoom, ((tx % n) + n) % n, ty, (tx * TILE_SIZE - ox).roundToInt(), (ty * TILE_SIZE - oy).roundToInt())
            }
        }
        return out
    }

    fun tilePath(z: Int, x: Int, y: Int) = "/api/maps/tiles/$z/$x/$y.png"

    // ── Links ──────────────────────────────────────────────────────────────────────────────────────────────────

    fun formatCoords(lat: Double, lng: Double) = "%.5f, %.5f".format(java.util.Locale.US, lat, lng)

    /** The `geo:` URI the system chooser opens in any installed maps app; the label (place name) is optional. */
    fun geoUri(lat: Double, lng: Double, name: String = ""): String {
        val ll = "%.6f,%.6f".format(java.util.Locale.US, lat, lng)
        val label = if (name.isBlank()) "" else URLEncoder.encode(name, "UTF-8").replace("+", "%20")
        return if (label.isEmpty()) "geo:$ll?q=$ll" else "geo:$ll?q=$ll($label)"
    }

    /**
     * A looked-up place's address without the name it starts with, cut to its first two parts: "Galata Tower, Bereketzade,
     * Beyoglu, Istanbul, Turkey" for the place "Galata Tower" becomes "Bereketzade, Beyoglu".
     */
    fun shortAddress(name: String?, address: String?): String {
        var rest = address.orEmpty().trim()
        val n = name.orEmpty().trim()
        if (n.isNotEmpty() && rest.startsWith(n, ignoreCase = true)) rest = rest.substring(n.length).trimStart(' ', ',', ';', ':', '·', '-')
        return rest.split(',').map { it.trim() }.filter { it.isNotEmpty() }.take(2).joinToString(", ")
    }

    /** A web link to OpenStreetMap, the fallback when no maps app answers the `geo:` link. */
    fun osmUrl(lat: Double, lng: Double): String {
        val a = "%.6f".format(java.util.Locale.US, lat)
        val b = "%.6f".format(java.util.Locale.US, lng)
        return "https://www.openstreetmap.org/?mlat=$a&mlon=$b#map=17/$a/$b"
    }

    /** Chat-list, reply, pin and notification text for a location message with the decrypted [body]. */
    fun previewText(body: String?): String {
        val b = parseBody(body) ?: return "📍 Location"
        return when {
            b.liveUntil != null -> "📍 Live location"
            b.name.isNotBlank() -> "📍 Location: ${b.name.replace('\n', ' ')}"
            else -> "📍 Location"
        }
    }

    /** The translation key family for a failed send. */
    fun errorText(code: String?): String = when (code) {
        "location_invalid" -> "That location could not be sent."
        "federation_unsupported_type" -> "Locations cannot be sent to chats shared with another server."
        else -> "The location could not be sent."
    }
}
