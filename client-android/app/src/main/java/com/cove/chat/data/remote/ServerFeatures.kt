package com.cove.chat.data.remote

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The optional server features an admin can switch off, as the app currently knows them. Fed from the capability
 * list of every WebSocket `hello` event (sent on connect and again when an admin changes a switch), so a change
 * reaches open apps at once. Every Whisper entry point reads [whisper]; nothing else decides.
 */
class ServerFeatures {
    private val _whisper = MutableStateFlow(true)

    /** True while Whisper is available (also before the server has said anything). */
    val whisper: StateFlow<Boolean> = _whisper.asStateFlow()

    private val _botUploads = MutableStateFlow(false)

    /** True while the server lets admins upload bots (managed on the web; Android only points there). */
    val botUploads: StateFlow<Boolean> = _botUploads.asStateFlow()

    private val _plugins = MutableStateFlow(false)

    /** True while the server has plugins and server themes (capability "plugins"). */
    val plugins: StateFlow<Boolean> = _plugins.asStateFlow()

    private val _location = MutableStateFlow(false)

    /** True while the server knows `location` messages (older servers do not). */
    val location: StateFlow<Boolean> = _location.asStateFlow()

    private val _contacts = MutableStateFlow(false)

    /** True while the server knows `contact` messages and the private contact details (older servers do not). */
    val contacts: StateFlow<Boolean> = _contacts.asStateFlow()

    private val _sos = MutableStateFlow(false)

    /** True while the server has SOS and emergency contacts on (an admin can switch it off; older servers do not know it). */
    val sos: StateFlow<Boolean> = _sos.asStateFlow()

    private val _twoFactor = MutableStateFlow(false)

    /** True while the server has two-step sign-in (older servers do not know it). */
    val twoFactor: StateFlow<Boolean> = _twoFactor.asStateFlow()

    private val _passkeys = MutableStateFlow(false)

    /** True while passkeys are on and the server has a web address they can work on. */
    val passkeys: StateFlow<Boolean> = _passkeys.asStateFlow()

    private val _chatFolders = MutableStateFlow(false)

    /** True while the server has chat folders and "mark as unread" (older servers do not). */
    val chatFolders: StateFlow<Boolean> = _chatFolders.asStateFlow()

    private val _maps = MutableStateFlow(false)

    /** True while the server's map proxy is on; without it locations show as coordinates and there is no map picker. */
    val maps: StateFlow<Boolean> = _maps.asStateFlow()

    private val _mapsAttribution = MutableStateFlow("© OpenStreetMap")

    /** The credit line the server asks for on maps (set when the server version is read). */
    val mapsAttribution: StateFlow<String> = _mapsAttribution.asStateFlow()

    /** Remembers the credit line from `GET /api/version`. */
    fun setMapsAttribution(text: String) { if (text.isNotBlank()) _mapsAttribution.value = text }

    /** How the server keeps the area around shared places (`[maps] area_cache`): the flag, radius in km and deepest zoom. */
    data class MapsArea(val enabled: Boolean = false, val radiusKm: Int = 2, val maxZoom: Int = 16)

    private val _mapsArea = MutableStateFlow(MapsArea())
    val mapsArea: StateFlow<MapsArea> = _mapsArea.asStateFlow()

    /** Remembers the offline-area settings from `GET /api/version`. */
    fun setMapsArea(enabled: Boolean, radiusKm: Int, maxZoom: Int) {
        _mapsArea.value = if (enabled) MapsArea(true, radiusKm.coerceIn(1, 10), maxZoom.coerceIn(10, 19)) else MapsArea()
    }

    /** The maps fields of a `hello` event: the credit line and offline-area settings an admin may have just changed. */
    data class MapsHello(val attribution: String = "", val areaCache: Boolean = false, val radiusKm: Int = 0, val maxZoom: Int = 0)

    companion object {
        /** Reads the maps fields out of a `hello` payload; missing fields (maps off, older server) become the defaults. */
        fun parseMapsHello(payload: kotlinx.serialization.json.JsonObject): MapsHello {
            fun prim(k: String) = payload[k] as? kotlinx.serialization.json.JsonPrimitive
            return MapsHello(
                attribution = prim("maps_attribution")?.takeIf { it.isString }?.content.orEmpty(),
                areaCache = prim("maps_area_cache")?.content == "true",
                radiusKm = prim("maps_area_radius_km")?.content?.toIntOrNull() ?: 0,
                maxZoom = prim("maps_area_max_zoom")?.content?.toIntOrNull() ?: 0,
            )
        }
    }

    /** Applies the maps fields of a `hello` event; a hello without them (maps off) leaves the last credit line in place. */
    fun applyMapsHello(h: MapsHello) {
        setMapsAttribution(h.attribution)
        setMapsArea(h.areaCache, h.radiusKm, h.maxZoom)
    }

    private val _stickers = MutableStateFlow(false)

    /** True while the server has sticker packs (capability "stickers"). */
    val stickers: StateFlow<Boolean> = _stickers.asStateFlow()

    private val _reminders = MutableStateFlow(false)

    /** True while the server has message reminders (capability "reminders"). */
    val reminders: StateFlow<Boolean> = _reminders.asStateFlow()

    private val _emailAlerts = MutableStateFlow(false)

    /** True while the server sends email alerts (capability "email_alerts"). */
    val emailAlerts: StateFlow<Boolean> = _emailAlerts.asStateFlow()

    private val _messageGroups = MutableStateFlow(false)

    /** True while the server keeps files sent together as one message (capability "message_groups"). */
    val messageGroups: StateFlow<Boolean> = _messageGroups.asStateFlow()

    private val _webAddress = MutableStateFlow("")

    /** A page of the server's web client (`app_sign_in_url`), so its links are known as this server's; empty when it names none. */
    val webAddress: StateFlow<String> = _webAddress.asStateFlow()

    /** Remembers the web client's address from `GET /api/version`. */
    fun setWebAddress(url: String) { _webAddress.value = url }

    /** Applies a capability list; null or empty (unknown) changes nothing visible. Returns true when Whisper changed. */
    fun update(capabilities: List<String>?): Boolean {
        _botUploads.value = ApiStandard.hasCapability(capabilities, "bot_uploads")
        _plugins.value = ApiStandard.hasCapability(capabilities, "plugins")
        _location.value = ApiStandard.hasCapability(capabilities, "location")
        _contacts.value = ApiStandard.hasCapability(capabilities, "contacts")
        _sos.value = ApiStandard.hasCapability(capabilities, "sos")
        _maps.value = ApiStandard.hasCapability(capabilities, "maps")
        _twoFactor.value = ApiStandard.hasCapability(capabilities, "two_factor")
        _passkeys.value = ApiStandard.hasCapability(capabilities, "passkeys")
        _chatFolders.value = ApiStandard.hasCapability(capabilities, "chat_folders")
        _stickers.value = ApiStandard.hasCapability(capabilities, "stickers")
        _reminders.value = ApiStandard.hasCapability(capabilities, "reminders")
        _emailAlerts.value = ApiStandard.hasCapability(capabilities, "email_alerts")
        _messageGroups.value = ApiStandard.hasCapability(capabilities, "message_groups")
        val on = ApiStandard.supportsWhisper(capabilities)
        val changed = _whisper.value != on
        _whisper.value = on
        return changed
    }

    /** Forgets what the last server said (signing out, switching server). */
    fun reset() {
        _botUploads.value = false
        _plugins.value = false
        _location.value = false
        _contacts.value = false
        _sos.value = false
        _maps.value = false
        _twoFactor.value = false
        _passkeys.value = false
        _chatFolders.value = false
        _reminders.value = false
        _stickers.value = false
        _emailAlerts.value = false
        _messageGroups.value = false
        _webAddress.value = ""
        _mapsArea.value = MapsArea()
        _whisper.value = true
    }
}
