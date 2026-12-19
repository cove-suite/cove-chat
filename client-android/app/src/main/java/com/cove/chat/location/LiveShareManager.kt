package com.cove.chat.location

import android.content.Context
import com.cove.chat.CoveApp
import com.cove.chat.data.remote.WebSocketManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.encodeToJsonElement

/** A live location this phone is sending. */
data class LiveShare(val channelId: String, val messageId: String, val untilMs: Long)

/**
 * The live locations being sent from this phone. A send announces the share ([expect]); when the server echoes my
 * message ([bind]) it starts, and [LiveLocationService] feeds positions into [onFix], which applies the throttle
 * (at most every 10 s, after moving more than 15 m, or a 60 s heartbeat). A share ends on Stop, on its end time,
 * when sign-out happens, or when location permission goes away.
 */
object LiveShareManager {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = false }
    private val pending = HashMap<String, Pair<Long, Long>>()
    private val throttle = HashMap<String, ThrottleState>()
    private val expiry = HashMap<String, Job>()
    private var last: Fix? = null

    private val _shares = MutableStateFlow<Map<String, LiveShare>>(emptyMap())

    /** Active shares by message id. */
    val shares: StateFlow<Map<String, LiveShare>> = _shares.asStateFlow()

    private fun ws(): WebSocketManager = CoveApp.instance.webSocketManager

    /** Remembers that the next own location message in [channelId] is a live share ending at [untilMs]. */
    @Synchronized fun expect(channelId: String, untilMs: Long) { pending[channelId] = untilMs to System.currentTimeMillis() }

    /** The send failed: forget the expectation. */
    @Synchronized fun cancelExpected(channelId: String) { pending.remove(channelId) }

    /** An own location message came back from the server: if it was announced as live, start sending positions. */
    fun bind(context: Context, channelId: String, messageId: String) {
        val p = synchronized(this) { pending.remove(channelId) } ?: return
        if (System.currentTimeMillis() - p.second > 30_000) return
        val share = LiveShare(channelId, messageId, p.first)
        _shares.update { it + (messageId to share) }
        expiry[messageId] = scope.launch {
            delay((share.untilMs - System.currentTimeMillis()).coerceAtLeast(0))
            stop(context, messageId, notify = false)
        }
        LiveLocationService.start(context)
        last?.let { sendTo(share, it, System.currentTimeMillis()) }
    }

    /** A new reading from the service. */
    fun onFix(fix: Fix, nowMs: Long = System.currentTimeMillis()) {
        last = fix
        tick(nowMs)
        // The SOS (when on) rides on the same readings and the same service.
        com.cove.chat.sos.SosManager.onFix(fix, nowMs)
    }

    /** The newest reading, or null when none arrived since the service started. */
    fun lastFix(): Fix? = last

    /** Forgets the reading once nothing needs it any more. */
    fun clearLast() { last = null }

    /** Re-evaluates every share against the last reading (the heartbeat when nothing moved). */
    fun tick(nowMs: Long = System.currentTimeMillis()) {
        val fix = last ?: return
        for (share in _shares.value.values) sendTo(share, fix, nowMs)
    }

    private fun sendTo(share: LiveShare, fix: Fix, nowMs: Long) {
        if (nowMs >= share.untilMs) return
        val prev = synchronized(this) { throttle[share.messageId] }
        if (!LocationLogic.shouldSend(prev, fix.lat, fix.lng, nowMs)) return
        synchronized(this) { throttle[share.messageId] = ThrottleState(nowMs, fix.lat, fix.lng) }
        scope.launch {
            val payload = json.encodeToJsonElement(OutboundLocationUpdate(share.channelId, share.messageId, fix.lat, fix.lng, fix.acc.takeIf { it > 0 }))
            ws().sendSignaling("location_update", payload)
        }
    }

    /** Ends one share. [notify] tells the server (a Stop press); an expiry needs no message, the server ends it itself. */
    fun stop(context: Context, messageId: String, notify: Boolean) {
        val share = _shares.value[messageId]
        expiry.remove(messageId)?.cancel()
        synchronized(this) { throttle.remove(messageId) }
        _shares.update { it - messageId }
        if (notify && share != null) {
            scope.launch { ws().sendSignaling("location_stop", json.encodeToJsonElement(OutboundLocationStop(share.channelId, messageId))) }
        }
        // An SOS that is on keeps the service (and the reading) alive.
        if (_shares.value.isEmpty() && !com.cove.chat.sos.SosManager.isActive) { last = null; LiveLocationService.stop(context) }
        else if (_shares.value.isEmpty()) LiveLocationService.start(context)
    }

    /** Stops a share started before the app restarted (its bubble still says live): the server accepts a stop from the sender. */
    fun stopRemote(channelId: String, messageId: String) {
        scope.launch { ws().sendSignaling("location_stop", json.encodeToJsonElement(OutboundLocationStop(channelId, messageId))) }
    }

    /** Ends every share (sign-out, permission taken away). */
    fun stopAll(context: Context, notify: Boolean = true) {
        for (id in _shares.value.keys.toList()) stop(context, id, notify)
    }
}
