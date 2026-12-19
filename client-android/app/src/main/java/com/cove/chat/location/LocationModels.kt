package com.cove.chat.location

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * The moving part of a live location as history lists it (`live_state`), and as `location_live` events change it.
 * [until] is empty when the state came from an event, which does not repeat the end time.
 */
@Serializable
data class LiveState(
    val lat: Double = 0.0,
    val lng: Double = 0.0,
    val acc: Double = 0.0,
    @SerialName("updated_at") val updatedAt: String = "",
    val until: String = "",
    val ended: Boolean = false
)

/** Payload of the `location_live` event. */
@Serializable
data class LocationLiveEvent(
    @SerialName("channel_id") val channelId: String = "",
    @SerialName("message_id") val messageId: String = "",
    val lat: Double = 0.0,
    val lng: Double = 0.0,
    val acc: Double = 0.0,
    @SerialName("updated_at") val updatedAt: String = "",
    val ended: Boolean = false
)

/** Outbound `location_update`: a new position of a live location I share. */
@Serializable
data class OutboundLocationUpdate(
    @SerialName("channel_id") val channelId: String,
    @SerialName("message_id") val messageId: String,
    val lat: Double,
    val lng: Double,
    val acc: Double? = null
)

/** Outbound `location_stop`. */
@Serializable
data class OutboundLocationStop(
    @SerialName("channel_id") val channelId: String,
    @SerialName("message_id") val messageId: String
)

/** A place found by search. */
@Serializable
data class MapPlace(val name: String = "", val address: String = "", val lat: Double = 0.0, val lng: Double = 0.0)

/** The decrypted body of a `location` message. */
data class LocationBody(
    val lat: Double,
    val lng: Double,
    val acc: Double = 0.0,
    val name: String = "",
    val address: String = "",
    /** RFC 3339 end time of a live share; null for a plain location. */
    val liveUntil: String? = null
)

/** What a bubble shows for a location message right now. */
sealed interface LiveView {
    data object Place : LiveView
    data class Live(val lat: Double, val lng: Double, val acc: Double, val updatedAtMs: Long, val untilMs: Long) : LiveView
    data class Ended(val lat: Double, val lng: Double, val lastSeenMs: Long) : LiveView
}

/** A tile to draw and where, relative to the map's top-left corner (pixels). */
data class TilePlacement(val z: Int, val x: Int, val y: Int, val left: Int, val top: Int, val size: Int = 256)

/** A tile to fetch ahead of time. */
data class TileRef(val z: Int, val x: Int, val y: Int)

/**
 * An already loaded tile of a lower zoom standing in for one still loading. [subX] and [subY] say which of the
 * `2^[up]` by `2^[up]` pieces of the parent covers the child, so the child draws only that piece, scaled up.
 */
data class ParentTile(val z: Int, val x: Int, val y: Int, val up: Int, val subX: Int, val subY: Int)

/** The throttle state of one live share. */
data class ThrottleState(val lastAtMs: Long, val lastLat: Double, val lastLng: Double)
