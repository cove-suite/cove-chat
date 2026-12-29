package com.cove.chat

import android.app.Application
import com.cove.chat.data.local.LocalData
import com.cove.chat.data.local.PreferencesManager
import com.cove.chat.data.model.fileMeta
import com.cove.chat.data.remote.ApiClient
import com.cove.chat.data.remote.WebSocketManager
import com.cove.chat.data.remote.inviteRefusedText
import com.cove.chat.data.remote.shouldNotifyInviteRefused
import com.cove.chat.notify.notifyIncoming
import com.cove.chat.notify.CallCoordinator
import com.cove.chat.notify.NotificationHelper
import com.cove.chat.service.BackgroundConnection
import com.cove.chat.rtc.WebRTCManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class CoveApp : Application() {
    lateinit var preferencesManager: PreferencesManager
        private set
    lateinit var apiClient: ApiClient
        private set
    lateinit var webSocketManager: WebSocketManager
        private set
    /**
     * The call engine every screen uses. The name is historical: it is a [CallRouter] that picks the WebRTC SFU or the
     * encrypted UDP engine per call from the server's capabilities.
     */
    lateinit var webRTCManager: com.cove.chat.rtc.CallEngine
        private set
    lateinit var notificationHelper: NotificationHelper
        private set
    lateinit var updateManager: com.cove.chat.data.update.UpdateManager
        private set
    lateinit var whisperManager: com.cove.chat.whisper.WhisperManager
        private set

    /** Which optional server features are on (Whisper), from the server's capability list. */
    val serverFeatures = com.cove.chat.data.remote.ServerFeatures()
    internal val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** Files on their way into chats; made on first use, on the main thread. */
    val outbox by lazy {
        com.cove.chat.data.outbox.Outbox(CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate), com.cove.chat.ui.screens.AndroidOutboxIo(this))
    }

    /** The server's open room: whether there is one and who is in it. */
    val openRoom = com.cove.chat.rtc.OpenRoomState()

    /** Unsent text per chat, kept on this phone at once and synced (encrypted) with the user's other devices. */
    lateinit var draftSync: com.cove.chat.data.DraftSync
        private set

    /** Chat folders, shared by the chat list screens and kept current by `folders_update`. */
    lateinit var folderStore: com.cove.chat.data.FolderStore
        private set

    private val _sessionEnded = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    /** Emits when the server ended this device's session; the navigation graph then returns to the login screen. */
    val sessionEnded: SharedFlow<Unit> = _sessionEnded.asSharedFlow()

    /** Signs out of this phone without contacting the server (lock-screen "Sign out" for a forgotten passcode). */
    fun endSessionLocally() {
        signOutLocally()
        com.cove.chat.security.AppLock.reset()
        _sessionEnded.tryEmit(Unit)
    }

    /** The local half of signing out: stop the socket, forget the session, wipe what this phone cached. */
    fun signOutLocally() {
        // A live location must not keep sending after sign-out: tell the server it ended, then stop the service.
        com.cove.chat.location.LiveShareManager.stopAll(this, notify = true)
        com.cove.chat.sos.SosManager.reset(this)
        webSocketManager.disconnect()
        draftSync.reset()
        folderStore.reset()
        com.cove.chat.data.ReminderStore.reset()
        com.cove.chat.ui.screens.forgetQuoted()
        com.cove.chat.push.PushRegistration.forget(this)
        whisperManager.reset()
        serverFeatures.reset()
        openRoom.reset()
        outbox.clear()
        com.cove.chat.data.model.GroupMemory.clear()
        com.cove.chat.ui.screens.tileCache.evictAll()
        com.cove.chat.data.remote.ProtectionState.end()
        preferencesManager.clearAuth()
        LocalData.wipe(this)
        BackgroundConnection.sync(this)
    }

    companion object {
        lateinit var instance: CoveApp
            private set
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (level >= TRIM_MEMORY_RUNNING_LOW) com.cove.chat.emoji.EmojiEngine.trimMemory()
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        // The newer Cut and Copy bubble cannot be kept off the formatting bar (KeepFormatBarFree).
        @OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
        run { androidx.compose.foundation.ComposeFoundationFlags.isNewContextMenuEnabled = false }

        preferencesManager = PreferencesManager(this)
        apiClient = ApiClient(preferencesManager)
        com.cove.chat.data.local.ClientCache.init(this)
        com.cove.chat.emoji.EmojiEngine.init(this, preferencesManager)
        webSocketManager = WebSocketManager(preferencesManager)
        webRTCManager = com.cove.chat.rtc.CallRouter(this, webSocketManager, preferencesManager, apiClient, WebRTCManager(this, webSocketManager))

        notificationHelper = NotificationHelper(this)
        folderStore = com.cove.chat.data.FolderStore(
            object : com.cove.chat.data.FoldersTransport {
                override suspend fun get() = apiClient.getFolders()
                override suspend fun put(state: com.cove.chat.data.model.FoldersState) = apiClient.putFolders(state)
            },
            CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        )
        updateManager = com.cove.chat.data.update.UpdateManager(this, preferencesManager)
        // A quiet, rate-limited look for a newer APK shortly after start; it never downloads unless the user opted in.
        appScope.launch {
            kotlinx.coroutines.delay(20_000)
            updateManager.check()
        }
        whisperManager = com.cove.chat.whisper.WhisperManager(this, webSocketManager, { preferencesManager.userId }, { preferencesManager.username })
        whisperManager.notifier = object : com.cove.chat.whisper.WhisperNotifier {
            override fun request(invite: com.cove.chat.whisper.WhisperInvite) {
                if (serverFeatures.whisper.value && preferencesManager.notificationsEnabled) notificationHelper.showWhisperRequest(invite)
            }
            override fun cancelRequest(sessionId: String) = notificationHelper.cancelWhisperRequest(sessionId)
            override fun message(session: com.cove.chat.whisper.WhisperSession) {
                if (preferencesManager.notificationsEnabled) notificationHelper.showWhisperMessage(session.id, session.peerName)
            }
        }
        appScope.launch(kotlinx.coroutines.Dispatchers.Main) {
            webSocketManager.messageFlow.collect { m ->
                // My own file came back: its place among the files on their way is given up.
                if (m.type == "file" && m.senderId == preferencesManager.userId && outbox.batches.value.isNotEmpty()) m.fileMeta()?.let { outbox.onEcho(m.channelId, it.fileId) }
            }
        }
        appScope.launch(kotlinx.coroutines.Dispatchers.Main) {
            webSocketManager.messageErrorFlow.collect { e -> outbox.onError(e.channelId, e.code, e.groupId, e.groupPos) }
        }
        appScope.launch {
            webSocketManager.messageFlow.collect { m ->
                // My own live location came back from the server: start sending positions for it.
                if (m.type == "location" && m.senderId == preferencesManager.userId) com.cove.chat.location.LiveShareManager.bind(this@CoveApp, m.channelId, m.id)
                // A reminder looks up the message it quotes first; that must not hold up the alerts behind it.
                if (m.type == "reminder") launch { notifyIncoming(m) } else notifyIncoming(m)
            }
        }
        appScope.launch {
            webSocketManager.ownReadFlow.collect { notificationHelper.readElsewhere(it.channelId, it.unreadCount) }
        }
        // The server's capability list (on connect, and again when an admin switches Whisper): hide its UI at once.
        appScope.launch {
            webSocketManager.capabilitiesFlow.collect { caps ->
                serverFeatures.update(caps)
                openRoom.onCapabilities(caps)
                // Every hello (also after a reconnect) may follow changes this phone missed.
                // The reminders load on their own, so a slow answer does not hold up what follows.
                if (serverFeatures.reminders.value) launch { com.cove.chat.data.ReminderStore.refresh { apiClient.getReminders() } }
                else com.cove.chat.data.ReminderStore.reset()
                if (serverFeatures.chatFolders.value) withContext(Dispatchers.Main) { folderStore.refresh() }
                if (serverFeatures.sos.value && !preferencesManager.authToken.isNullOrBlank()) com.cove.chat.sos.SosManager.refresh(this@CoveApp)
                if (!serverFeatures.whisper.value) withContext(Dispatchers.Main) { whisperManager.dropPendingInvites() }
            }
        }
        appScope.launch(Dispatchers.Main.immediate) {
            webSocketManager.signalingFlow.collect { (type, payload) ->
                (payload as? kotlinx.serialization.json.JsonObject)?.let { openRoom.onServerEvent(type, it) }
            }
        }
        appScope.launch { webSocketManager.connectionState.collect { up -> if (!up) openRoom.onDisconnected() } }
        // The map credit line and offline-area settings ride in the same hello: a changed setting shows without a version fetch.
        appScope.launch { webSocketManager.mapsHelloFlow.collect { serverFeatures.applyMapsHello(it) } }
        appScope.launch {
            webSocketManager.authFailedFlow.collect {
                withContext(Dispatchers.Main) { signOutLocally() }
                _sessionEnded.emit(Unit)
            }
        }
        // A remote server refused a federated invitation: tell the channel's admins and owners (as the web client does).
        appScope.launch {
            webSocketManager.inviteRefusedFlow.collect { refused ->
                val me = preferencesManager.userId
                val channel = apiClient.getChannels().getOrNull()?.firstOrNull { it.id == refused.channelId } ?: return@collect
                val role = channel.memberRoles[me] ?: channel.userRole
                if (!shouldNotifyInviteRefused(role)) return@collect
                withContext(Dispatchers.Main) {
                    com.cove.chat.ui.components.I18nToast.make(
                        this@CoveApp, inviteRefusedText(refused.address), android.widget.Toast.LENGTH_LONG
                    ).show()
                }
            }
        }
        appScope.launch {
            webSocketManager.reminderFlow.collect {
                if (serverFeatures.reminders.value) com.cove.chat.data.ReminderStore.refresh { apiClient.getReminders() }
            }
        }
        appScope.launch { webSocketManager.foldersFlow.collect { withContext(Dispatchers.Main) { folderStore.onServerState(it) } } }
        // SOS: my own SOS changing (another device, the server's sweep), alerts to clear, and emergency-contact changes.
        appScope.launch { webSocketManager.sosUpdateFlow.collect { com.cove.chat.sos.SosManager.onUpdate(this@CoveApp, it) } }
        appScope.launch { webSocketManager.safetyContactFlow.collect { com.cove.chat.sos.SosManager.onContact() } }
        // Scheduled messages: load the pending list whenever the socket (re)connects, and say why one was dropped.
        appScope.launch {
            webSocketManager.connectionState.collect { up ->
                if (up) apiClient.getMyScheduled().onSuccess { webSocketManager.setScheduled(it) }
            }
        }
        appScope.launch {
            webSocketManager.scheduledDroppedFlow.collect { u ->
                withContext(Dispatchers.Main) {
                    com.cove.chat.ui.components.I18nToast.make(
                        this@CoveApp, com.cove.chat.data.model.ScheduledLogic.dropText(u.reason), android.widget.Toast.LENGTH_LONG
                    ).show()
                }
            }
        }
        // Synced drafts: encrypted with the chat key like a message; loaded whenever the socket (re)connects and
        // kept current by `draft_update`. Drafts that arrived before their chat key are retried when keys arrive.
        draftSync = com.cove.chat.data.DraftSync(
            transport = object : com.cove.chat.data.DraftTransport {
                override suspend fun put(channelId: String, req: com.cove.chat.data.model.PutDraftRequest) = apiClient.putDraft(channelId, req).getOrNull()
                override suspend fun delete(channelId: String) = apiClient.deleteDraft(channelId).isSuccess
                override suspend fun list() = apiClient.getMyDrafts().getOrNull()
            },
            crypto = object : com.cove.chat.data.DraftCrypto {
                override fun encrypt(channelId: String, text: String) = com.cove.chat.crypto.CryptoManager.encryptMessage(channelId, text)
                // decryptBytes, not decryptMessage: the message body cache must never hold a draft.
                override fun decrypt(channelId: String, base64Ciphertext: String, base64Nonce: String): String? = runCatching {
                    com.cove.chat.crypto.CryptoManager.decryptBytes(
                        channelId,
                        android.util.Base64.decode(base64Ciphertext, android.util.Base64.NO_WRAP),
                        android.util.Base64.decode(base64Nonce, android.util.Base64.NO_WRAP)
                    )?.toString(Charsets.UTF_8)
                }.getOrNull()
            },
            scheduler = com.cove.chat.data.CoroutineDraftScheduler(appScope),
            scope = appScope
        )
        appScope.launch {
            webSocketManager.connectionState.collect { up -> if (up) draftSync.load() }
        }
        appScope.launch { webSocketManager.draftUpdateFlow.collect { draftSync.onUpdate(it) } }
        appScope.launch { com.cove.chat.crypto.CryptoManager.keyVersion.collect { draftSync.retryWaiting() } }
        CallCoordinator.start(this)

        // Auto-connect WebSocket if auth token exists
        if (!preferencesManager.authToken.isNullOrBlank()) {
            webSocketManager.connect()
            BackgroundConnection.sync(this)
        }
        registerReconnectOnNetwork()
    }

    /**
     * A network that comes back (or a switch from Wi-Fi to mobile data) ends the socket's wait before its next attempt, and
     * makes an apparently open socket prove it is alive. Only wakes a connection loop that is already running.
     */
    private fun registerReconnectOnNetwork() {
        runCatching {
            val cm = getSystemService(android.content.Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager
            cm.registerDefaultNetworkCallback(object : android.net.ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: android.net.Network) {
                    webSocketManager.reconnectNow()
                }
            })
        }
    }
}
