package com.cove.chat.sos

import android.content.Context
import com.cove.chat.CoveApp
import com.cove.chat.location.DeviceLocation
import com.cove.chat.location.Fix
import com.cove.chat.location.LiveLocationService
import com.cove.chat.location.LiveShareManager
import com.cove.chat.location.LocationLogic
import com.cove.chat.location.ThrottleState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * My SOS, my emergency contacts and the people who named me theirs. While my SOS is on, the location foreground
 * service of live location keeps running and feeds its readings here ([onFix]); they go to the server as SOS
 * positions with the same throttle as a live location. Nothing here stores a position or a note on disk, and none of
 * it is logged.
 */
object SosManager {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    private val _active = MutableStateFlow<SosState?>(null)

    /** My own SOS while one exists (also after it ended, until [finish] clears it). */
    val active: StateFlow<SosState?> = _active.asStateFlow()

    private val _contacts = MutableStateFlow<List<SosContact>>(emptyList())

    /** The people I asked to be my emergency contacts. */
    val contacts: StateFlow<List<SosContact>> = _contacts.asStateFlow()

    private val _requests = MutableStateFlow<List<SosContact>>(emptyList())

    /** The people who asked me (waiting, or agreed by me). */
    val requests: StateFlow<List<SosContact>> = _requests.asStateFlow()

    private val _settings = MutableStateFlow(SosSettings())
    val settings: StateFlow<SosSettings> = _settings.asStateFlow()

    private val _locationOff = MutableStateFlow(false)

    /** True when my SOS went out without a position (no permission or location is off). */
    val locationOff: StateFlow<Boolean> = _locationOff.asStateFlow()

    private val _loaded = MutableStateFlow(false)

    /** True once the contacts and settings were read at least once. */
    val loaded: StateFlow<Boolean> = _loaded.asStateFlow()

    private var requestsLoaded = false
    private var throttle: ThrottleState? = null

    private fun api() = CoveApp.instance.apiClient
    private fun me(): String = CoveApp.instance.preferencesManager.userId.orEmpty()

    /** True while my SOS is on (not ended, not past its end time). */
    val isActive: Boolean get() = SosLogic.isActive(_active.value, System.currentTimeMillis())

    /** Reads contacts, requests, settings and any SOS already on (after sign-in, a reconnect, or a restart of the app). */
    fun refresh(context: Context? = null) {
        scope.launch {
            api().getSafetyContacts().onSuccess { list -> _contacts.value = list }
            api().getSafetyRequests().onSuccess { list -> _requests.value = list; requestsLoaded = true }
            api().getSafetySettings().onSuccess { _settings.value = it }
            api().getActiveSos().onSuccess { state ->
                _active.value = state?.takeIf { SosLogic.isActive(it, System.currentTimeMillis()) }
                // After a restart of the app the position service starts again.
                if (_active.value != null && context != null && canShareLocation(context)) LiveLocationService.start(context)
            }
            _loaded.value = true
        }
    }

    suspend fun reloadContacts() {
        api().getSafetyContacts().onSuccess { _contacts.value = it }
        api().getSafetyRequests().onSuccess { _requests.value = it; requestsLoaded = true }
    }

    /** The people whose SOS may ring through mute here: those who asked me and I agreed. */
    suspend fun acceptedAskers(): Set<String> {
        if (!requestsLoaded) api().getSafetyRequests().onSuccess { _requests.value = it; requestsLoaded = true }
        return _requests.value.filter { it.accepted }.map { it.userId }.toSet()
    }

    fun saveSettings(settings: SosSettings, onDone: (Result<SosSettings>) -> Unit = {}) {
        scope.launch {
            val r = api().saveSafetySettings(settings)
            r.onSuccess { _settings.value = it }
            onDone(r)
        }
    }

    // ── My SOS ────────────────────────────────────────────────────────────────────────────────────────────────

    fun canShareLocation(context: Context): Boolean = DeviceLocation.hasPermission(context) && DeviceLocation.providerEnabled(context)

    /**
     * Sends the SOS after the hold and the countdown. It goes out even when the position is unavailable; [locationOff]
     * then says so. With a position source, the location service starts and keeps the contacts up to date.
     */
    suspend fun start(context: Context, note: String): Result<SosState> {
        val r = api().startSos(SosLogic.cleanNote(note).trim())
        val state = r.getOrNull()?.sosState ?: return Result.failure(r.exceptionOrNull() ?: IllegalStateException("no state"))
        _active.value = state
        throttle = null
        val canLocate = canShareLocation(context)
        _locationOff.value = !canLocate
        if (canLocate) {
            LiveLocationService.start(context)
            LiveShareManager.lastFix()?.let { onFix(it, System.currentTimeMillis()) }
        }
        return Result.success(state)
    }

    /** A new reading from the location service. Sends it when the throttle allows, and only while the SOS is on. */
    fun onFix(fix: Fix, nowMs: Long = System.currentTimeMillis()) {
        val state = _active.value ?: return
        if (!SosLogic.isActive(state, nowMs)) return
        if (!LocationLogic.shouldSend(throttle, fix.lat, fix.lng, nowMs)) return
        throttle = ThrottleState(nowMs, fix.lat, fix.lng)
        scope.launch {
            api().sendSosPosition(state.id, fix.lat, fix.lng, fix.acc.takeIf { it > 0 }).onSuccess { env ->
                env.sosState?.let { applyMine(it) }
            }
        }
    }

    /** The service's heartbeat: re-sends the last reading now and then, and notices that the hour ran out. */
    fun tick(context: Context, nowMs: Long = System.currentTimeMillis()) {
        val state = _active.value ?: return
        if (!SosLogic.isActive(state, nowMs)) { finish(context); return }
        LiveShareManager.lastFix()?.let { onFix(it, nowMs) }
    }

    /** "I'm safe": ends the SOS, stops sharing and tells the people it went to. */
    fun safe(context: Context, onDone: (Boolean) -> Unit = {}) = end(context, "safe", onDone)

    /** "Sent by mistake": ends it and removes the position. */
    fun cancel(context: Context, onDone: (Boolean) -> Unit = {}) = end(context, "cancel", onDone)

    private fun end(context: Context, action: String, onDone: (Boolean) -> Unit) {
        val id = _active.value?.id ?: run { onDone(false); return }
        scope.launch {
            val r = api().sosAction(id, action)
            // A 409 means it had already ended: the phone must stop either way.
            val ended = r.isSuccess || (r.exceptionOrNull() as? com.cove.chat.data.remote.ApiException)?.status == 409
            if (ended) finish(context)
            onDone(ended)
        }
    }

    /** "Add 1 hour" (up to 8 hours in all). */
    fun extend(onDone: (Result<SosState?>) -> Unit = {}) {
        val id = _active.value?.id ?: return
        scope.launch {
            val r = api().sosAction(id, "extend")
            r.getOrNull()?.let { applyMine(it) }
            onDone(r)
        }
    }

    /** "On my way" on someone else's SOS; the answer updates the card through `sos_update` too. */
    suspend fun onMyWay(id: String): Result<SosState?> = api().sosAction(id, "on-my-way")

    private fun applyMine(state: SosState) {
        if (state.id != _active.value?.id) return
        _active.update { state }
    }

    /** The SOS is over on this phone: forget it, and stop the service unless a live location still needs it. */
    fun finish(context: Context) {
        _active.value = null
        _locationOff.value = false
        throttle = null
        if (LiveShareManager.shares.value.isEmpty()) {
            LiveShareManager.clearLast()
            LiveLocationService.stop(context)
        } else LiveLocationService.start(context)
    }

    /** Sign-out: forget everything of this account on the phone (the server keeps its own record). */
    fun reset(context: Context) {
        _active.value = null
        _contacts.value = emptyList()
        _requests.value = emptyList()
        _settings.value = SosSettings()
        _locationOff.value = false
        _loaded.value = false
        requestsLoaded = false
        throttle = null
        if (LiveShareManager.shares.value.isEmpty()) LiveLocationService.stop(context)
    }

    // ── Events ────────────────────────────────────────────────────────────────────────────────────────────────

    /** `sos_update`: mine (state changes from another device or the server's sweep) or someone else's (alert cleanup). */
    fun onUpdate(context: Context, e: SosUpdateEvent) {
        val s = e.sosState ?: return
        if (s.kind == "contact_request") return
        if (s.userId == me()) {
            if (SosLogic.isActive(s, System.currentTimeMillis())) {
                val wasOff = _active.value == null
                _active.value = s
                if (wasOff && canShareLocation(context)) LiveLocationService.start(context)
            } else if (_active.value?.id == s.id) finish(context)
        } else if (s.status != "active") {
            SosNotifier.cancel(context, e.messageId)
        }
    }

    /** `safety_contact`: the lists are read again (the event carries only the change). */
    fun onContact() {
        scope.launch { reloadContacts() }
    }

    // ── Contacts ──────────────────────────────────────────────────────────────────────────────────────────────

    suspend fun addContact(userId: String): Result<SosContact> {
        val r = api().addSafetyContact(userId)
        r.onSuccess { c -> _contacts.update { list -> list.filterNot { it.userId == c.userId } + c } }
        return r
    }

    suspend fun removeContact(userId: String): Result<Unit> {
        val r = api().removeSafetyContact(userId)
        r.onSuccess { _contacts.update { list -> list.filterNot { it.userId == userId } } }
        return r
    }

    suspend fun answerRequest(userId: String, accept: Boolean): Result<Unit> {
        val r = api().answerSafetyRequest(userId, accept)
        if (r.isSuccess) reloadContacts()
        return r
    }

    suspend fun leaveRequest(userId: String): Result<Unit> {
        val r = api().leaveSafetyRequest(userId)
        if (r.isSuccess) reloadContacts()
        return r
    }
}
