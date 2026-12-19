package com.cove.chat.sos

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.cove.chat.CoveApp
import com.cove.chat.MainActivity
import com.cove.chat.crypto.CryptoManager
import com.cove.chat.data.model.Message
import com.cove.chat.notify.ActiveChat
import com.cove.chat.ui.components.t
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** What the alert screen shows: who needs help, their message, a shared phone, and the latest known state. */
data class SosAlert(
    val channelId: String,
    val messageId: String,
    val senderId: String,
    val senderName: String,
    val avatarId: String?,
    val note: String,
    val phone: String,
    val startedAt: String,
    val state: SosState? = null
)

/** The alert the app was asked to show (the full-screen intent, a tap on its notification, or a live SOS while the app is open). */
object SosAlertRequest {
    var current by mutableStateOf<SosAlert?>(null)
}

/** Asks the send flow to open (quick-settings tile, home-screen shortcut). The flow itself still needs the hold and the countdown. */
object SosFlowRequest {
    var open by mutableStateOf(false)
}

/**
 * The "SOS alerts" notification channel and the alert for someone else's SOS. The channel is high importance and its
 * own, so it is never muted with the chat channels. The alert carries no position and no note: only a name and a line,
 * and opens the alert screen.
 */
object SosNotifier {
    const val CHANNEL = "sos_alerts"
    const val ACTION_ALERT = "com.cove.chat.SOS_ALERT"
    const val ACTION_SEND = "com.cove.chat.SOS_SEND"
    private const val X_CHANNEL = "sos_channel_id"
    private const val X_MESSAGE = "sos_message_id"
    private const val X_SENDER = "sos_sender_id"
    private const val X_NAME = "sos_sender_name"
    private const val X_AVATAR = "sos_avatar_id"
    private const val X_NOTE = "sos_note"
    private const val X_PHONE = "sos_phone"
    private const val X_STARTED = "sos_started_at"

    fun ensureChannel(nm: NotificationManager) {
        if (Build.VERSION.SDK_INT < 26) return
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, t("SOS alerts"), NotificationManager.IMPORTANCE_HIGH).apply {
                description = t("Rings when someone who named you an emergency contact sends an SOS, even if you muted their chat")
                setSound(
                    RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
                    AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
                )
                enableVibration(true); vibrationPattern = longArrayOf(0, 600, 300, 600, 300, 600)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            }
        )
    }

    /** True where a full-screen alert may show: always before Android 14, after that only when the person allowed it. */
    fun canFullScreen(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < 34) return true
        return (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).canUseFullScreenIntent()
    }

    /** The system page where full-screen alerts are allowed (Android 14+); null earlier. */
    fun fullScreenSettings(context: Context): Intent? =
        if (Build.VERSION.SDK_INT >= 34) Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) else null

    fun alertIntent(context: Context, a: SosAlert): Intent =
        Intent(context, MainActivity::class.java).setAction(ACTION_ALERT)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra(X_CHANNEL, a.channelId).putExtra(X_MESSAGE, a.messageId).putExtra(X_SENDER, a.senderId).putExtra(X_NAME, a.senderName)
            .putExtra(X_AVATAR, a.avatarId).putExtra(X_NOTE, a.note).putExtra(X_PHONE, a.phone).putExtra(X_STARTED, a.startedAt)

    /** Reads the alert back from the intent a notification or the full-screen launch carried; null for any other intent. */
    fun alertFrom(intent: Intent?): SosAlert? {
        if (intent?.action != ACTION_ALERT) return null
        val message = intent.getStringExtra(X_MESSAGE) ?: return null
        return SosAlert(
            channelId = intent.getStringExtra(X_CHANNEL).orEmpty(), messageId = message, senderId = intent.getStringExtra(X_SENDER).orEmpty(),
            senderName = intent.getStringExtra(X_NAME).orEmpty(), avatarId = intent.getStringExtra(X_AVATAR), note = intent.getStringExtra(X_NOTE).orEmpty(),
            phone = intent.getStringExtra(X_PHONE).orEmpty(), startedAt = intent.getStringExtra(X_STARTED).orEmpty()
        )
    }

    /** Posts the alert: a full-screen intent where allowed, else a heads-up notification that opens the same screen. */
    fun show(context: Context, a: SosAlert) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val id = SosLogic.notificationId(a.messageId)
        val open = PendingIntent.getActivity(context, id, alertIntent(context, a), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(com.cove.chat.R.drawable.ic_notification)
            .setColor(0xFF9B2C26.toInt())
            .setContentTitle(t("{name} needs help").replace("{name}", a.senderName))
            .setContentText(t("Open to see where they are."))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setTimeoutAfter(SosLogic.HOUR_MS)
            .setContentIntent(open)
        if (canFullScreen(context)) builder.setFullScreenIntent(open, true)
        try { NotificationManagerCompat.from(context).notify(id, builder.build()) } catch (_: SecurityException) { /* permission revoked */ }
    }

    fun cancel(context: Context, messageId: String) {
        NotificationManagerCompat.from(context).cancel(SosLogic.notificationId(messageId))
    }

    /**
     * Raises the alert for a new SOS message: the notification, and the alert screen itself when the app is open on
     * another screen. The chat name and sender come from the channel list, the note and phone from the decrypted body.
     */
    suspend fun raise(app: CoveApp, m: Message) {
        val body = SosLogic.parseBody(CryptoManager.decryptMessage(m.channelId, m.ciphertext, m.nonce))
        val channel = app.apiClient.getChannels().getOrNull()?.firstOrNull { it.id == m.channelId }
        val alert = SosAlert(
            channelId = m.channelId, messageId = m.id, senderId = m.senderId,
            senderName = channel?.memberNames?.get(m.senderId) ?: channel?.displayName(app.preferencesManager.userId) ?: t("Someone"),
            avatarId = channel?.memberAvatars?.get(m.senderId), note = body?.note.orEmpty(), phone = body?.phone.orEmpty(),
            startedAt = body?.startedAt.orEmpty(), state = m.sosState
        )
        show(app, alert)
        if (ActiveChat.foreground) withContext(Dispatchers.Main) { SosAlertRequest.current = alert }
    }
}
