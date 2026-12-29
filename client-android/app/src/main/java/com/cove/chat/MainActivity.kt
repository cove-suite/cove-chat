package com.cove.chat

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import android.view.WindowManager
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import androidx.core.content.ContextCompat
import com.cove.chat.data.ChatLinks
import com.cove.chat.data.remote.AppSignIn
import com.cove.chat.data.remote.ProtectionState
import com.cove.chat.security.AppLock
import com.cove.chat.security.PermissionRules
import com.cove.chat.ui.components.ClientOutdatedDialog
import com.cove.chat.ui.screens.LockScreen
import com.cove.chat.notify.NotificationHelper
import com.cove.chat.notify.OpenChatRequest
import com.cove.chat.ui.navigation.NavGraph
import com.cove.chat.ui.theme.CoveTheme

class MainActivity : ComponentActivity() {

    private companion object {
        const val KEY_APP_SIGN_IN = "app_sign_in"
    }

    private val requestPermissionsLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { _ ->
        // Permissions granted/denied callback
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        checkAndRequestPermissions()
        // Before the intent: after the process was killed, the sign-in link needs the saved verifier and state.
        AppSignIn.restore(savedInstanceState?.getStringArrayList(KEY_APP_SIGN_IN))
        if (!CoveApp.instance.preferencesManager.authToken.isNullOrBlank() && !ProtectionState.signedIn) ProtectionState.start()
        // A share or a chat link is taken once: not again when the activity is rebuilt or reopened from the recent apps.
        if (!(com.cove.chat.share.ShareInbox.isShare(intent) || isChatLink(intent)) ||
            savedInstanceState == null && intent.flags and android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) handleOpenIntent(intent)

        com.cove.chat.ui.components.ChatBackgroundSettings.id = CoveApp.instance.preferencesManager.chatBackground
        com.cove.chat.ui.components.MessageLayoutSettings.bubbles = CoveApp.instance.preferencesManager.messageLayout == "bubbles"
        com.cove.chat.ui.components.IconStyleSettings.handDrawn = CoveApp.instance.preferencesManager.iconStyle == "doodle"
        com.cove.chat.themes.ThemeState.init(applicationContext, CoveApp.instance.preferencesManager)
        com.cove.chat.ui.components.AppLanguage.code = CoveApp.instance.preferencesManager.language
        com.cove.chat.ui.components.AppLanguage.direction = CoveApp.instance.preferencesManager.direction

        AppLock.init()
        applySecureFlag()

        setContent {
            CoveTheme {
                androidx.compose.runtime.CompositionLocalProvider(
                    dev.cove.kit.icons.LocalCoveIconStyle provides
                        if (com.cove.chat.ui.components.IconStyleSettings.handDrawn) dev.cove.kit.icons.CoveIconStyle.Doodle else dev.cove.kit.icons.CoveIconStyle.Standard
                ) {
                    Box(Modifier.fillMaxSize()) {
                        // Past its due date, "Protect your account" stands in for the whole app.
                        com.cove.chat.ui.screens.ProtectionHost {
                            // The SOS bar sits above every screen while my SOS is on.
                            com.cove.chat.ui.screens.SosBarFrame { NavGraph() }
                            com.cove.chat.ui.screens.ThemePreviewBar(Modifier.align(androidx.compose.ui.Alignment.BottomCenter))
                            com.cove.chat.ui.screens.SosSendHost()
                            com.cove.chat.ui.screens.SosAlertHost()
                        }
                        // The alert may show over the lock screen only while it is open.
                        androidx.compose.runtime.LaunchedEffect(com.cove.chat.sos.SosAlertRequest.current == null) {
                            if (com.cove.chat.sos.SosAlertRequest.current == null) showOverLockScreen(false)
                        }
                        if (AppLock.locked) LockScreen()
                        ClientOutdatedDialog()
                    }
                }
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        AppSignIn.save()?.let { outState.putStringArrayList(KEY_APP_SIGN_IN, it) }
    }

    override fun onStart() {
        super.onStart()
        AppLock.onForeground()
        applySecureFlag()
        // With push-only background mode the socket is closed while the app is away; bring it back (no-op when already up).
        if (!CoveApp.instance.preferencesManager.authToken.isNullOrBlank()) {
            CoveApp.instance.webSocketManager.connect()
            // Already running: skip any wait before the next attempt and check that an open socket still answers.
            CoveApp.instance.webSocketManager.reconnectNow()
        }
    }

    override fun onStop() {
        super.onStop()
        AppLock.onBackground()
    }

    /** With a passcode set, block screenshots and hide the content in the recent-apps view. */
    private fun applySecureFlag() {
        if (AppLock.enabled) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        handleOpenIntent(intent)
    }

    /** Notification taps carry the chat to open; NavGraph observes [OpenChatRequest]. */
    private fun showOverLockScreen(on: Boolean) {
        if (android.os.Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(on)
            setTurnScreenOn(on)
        } else {
            @Suppress("DEPRECATION")
            val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            if (on) window.addFlags(flags) else window.clearFlags(flags)
        }
    }

    private fun isChatLink(intent: android.content.Intent?): Boolean =
        intent?.action == android.content.Intent.ACTION_VIEW && intent.data?.scheme == "cove" && intent.data?.host == "open"

    private fun handleOpenIntent(intent: android.content.Intent?) {
        if (isChatLink(intent)) {
            ChatLinks.receive(intent?.dataString)
            return
        }
        if (com.cove.chat.share.ShareInbox.isShare(intent)) {
            if (!CoveApp.instance.preferencesManager.authToken.isNullOrBlank()) com.cove.chat.share.ShareInbox.receive(intent!!, packageName)
            return
        }
        if (intent?.action == android.content.Intent.ACTION_VIEW && intent.data?.scheme == "cove") {
            AppSignIn.receive(intent.dataString, !CoveApp.instance.preferencesManager.authToken.isNullOrBlank())
            return
        }
        // SOS: the alert for someone else's SOS (full-screen intent or a tap on its notification), and the send flow
        // from the quick-settings tile or the home-screen shortcut. The send flow still needs the hold and the countdown.
        com.cove.chat.sos.SosNotifier.alertFrom(intent)?.let {
            com.cove.chat.sos.SosAlertRequest.current = it
            showOverLockScreen(true)
            return
        }
        if (intent?.action == com.cove.chat.sos.SosNotifier.ACTION_SEND) {
            if (!CoveApp.instance.preferencesManager.authToken.isNullOrBlank()) com.cove.chat.sos.SosFlowRequest.open = true
            return
        }
        // Whisper notification actions: Accept (also tapping the request) and opening a session.
        val whisperId = intent?.getStringExtra(NotificationHelper.EXTRA_WHISPER_ID)
        if (whisperId != null) {
            val whisper = CoveApp.instance.whisperManager
            when (intent.action) {
                NotificationHelper.ACTION_ACCEPT_WHISPER -> { whisper.acceptById(whisperId)?.let { whisper.openRequest = it } }
                NotificationHelper.ACTION_OPEN_WHISPER -> whisper.openRequest = whisperId
            }
            return
        }
        val id = intent?.getStringExtra(NotificationHelper.EXTRA_CHANNEL_ID) ?: return
        val name = intent.getStringExtra(NotificationHelper.EXTRA_CHANNEL_NAME).orEmpty()
        if (intent.action == NotificationHelper.ACTION_ANSWER_CALL) {
            // Answer tapped on the ringing notification (or its full-screen version).
            com.cove.chat.notify.CallCoordinator.answer(CoveApp.instance, com.cove.chat.notify.IncomingCall(id, "", name))
            return
        }
        OpenChatRequest.channelName = name
        OpenChatRequest.messageId = intent.getStringExtra(NotificationHelper.EXTRA_MESSAGE_ID)
        OpenChatRequest.channelId = id
    }

    private fun checkAndRequestPermissions() {
        val notificationsGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        val needed = PermissionRules.atLaunch(Build.VERSION.SDK_INT, notificationsGranted)
        if (needed.isNotEmpty()) requestPermissionsLauncher.launch(needed.toTypedArray())
    }
}
