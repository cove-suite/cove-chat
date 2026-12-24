package com.cove.chat.location

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.cove.chat.MainActivity
import com.cove.chat.location.DeviceLocation.toFix
import com.cove.chat.sos.SosManager
import com.cove.chat.ui.components.t

/**
 * Foreground service (type `location`) that keeps a live location sending while the app is in the background. It
 * shows an ongoing notification, "Sharing your live location", with a Stop action. It runs only while at least one
 * live share is active and stops itself when the last one ends.
 */
class LiveLocationService : Service() {
    private var manager: LocationManager? = null
    private val handler = Handler(Looper.getMainLooper())
    private val heartbeat = object : Runnable {
        override fun run() {
            LiveShareManager.tick()
            SosManager.tick(applicationContext)
            if (LiveShareManager.shares.value.isEmpty() && !SosManager.isActive) stopSelf() else handler.postDelayed(this, 5_000)
        }
    }
    private val listener = object : LocationListener {
        override fun onLocationChanged(location: Location) = LiveShareManager.onFix(location.toFix())
        @Deprecated("Deprecated in Java") override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
        override fun onProviderEnabled(provider: String) {}
        override fun onProviderDisabled(provider: String) {}
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            LiveShareManager.stopAll(applicationContext, notify = true)
            if (!SosManager.isActive) stopSelf()
            return START_NOT_STICKY
        }
        if (intent?.action == ACTION_SAFE) {
            // "I'm safe" from the notification: end the SOS; finish() stops this service when nothing else needs it.
            SosManager.safe(applicationContext)
            return START_NOT_STICKY
        }
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        else startForeground(NOTIFICATION_ID, notification)
        startUpdates()
        handler.removeCallbacks(heartbeat)
        handler.postDelayed(heartbeat, 5_000)
        return START_NOT_STICKY
    }

    @SuppressLint("MissingPermission")
    private fun startUpdates() {
        if (!DeviceLocation.hasPermission(this)) {
            // Permission was taken away: nothing more can be sent, so end the shares instead of pretending.
            // An SOS that is on keeps going without a position (the contacts were told it has none).
            LiveShareManager.stopAll(applicationContext, notify = true)
            stopSelf()
            return
        }
        val lm = manager ?: (getSystemService(Context.LOCATION_SERVICE) as LocationManager).also { manager = it }
        lm.removeUpdates(listener)
        val provider = DeviceLocation.pickProvider(lm) ?: return
        runCatching {
            lm.requestLocationUpdates(provider, 5_000L, 0f, listener, Looper.getMainLooper())
            lm.getLastKnownLocation(provider)?.let { LiveShareManager.onFix(it.toFix()) }
        }
    }

    private fun buildNotification(): Notification {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            // The old channels had a badge, which cannot be changed, so these have new ids.
            nm.deleteNotificationChannel("live_location")
            nm.createNotificationChannel(NotificationChannel(CHANNEL, t("Live location"), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        }
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        if (SosManager.isActive) {
            // While an SOS is on, this is the SOS notification: it says so and ends it with "I'm safe".
            if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL_SOS) == null) {
                nm.deleteNotificationChannel("sos_active")
                nm.createNotificationChannel(NotificationChannel(CHANNEL_SOS, t("SOS active"), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
            }
            val safe = PendingIntent.getService(
                this, 2, Intent(this, LiveLocationService::class.java).setAction(ACTION_SAFE), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            return NotificationCompat.Builder(this, CHANNEL_SOS)
                .setSmallIcon(com.cove.chat.R.drawable.ic_notification)
                .setContentTitle(t("SOS active"))
                .setContentText(t("Sharing your live location with your emergency contacts."))
                .setOngoing(true).setSilent(true).setShowWhen(false)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setContentIntent(open)
                .addAction(0, t("I'm safe"), safe)
                .build()
        }
        val stop = PendingIntent.getService(
            this, 1, Intent(this, LiveLocationService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(com.cove.chat.R.drawable.ic_notification)
            .setContentTitle(t("Sharing your live location"))
            .setContentText(t("Only the people in the chat can see it."))
            .setOngoing(true).setSilent(true).setShowWhen(false)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(open)
            .addAction(0, t("Stop sharing"), stop)
            .build()
    }

    override fun onDestroy() {
        handler.removeCallbacks(heartbeat)
        runCatching { manager?.removeUpdates(listener) }
        super.onDestroy()
    }

    companion object {
        private const val NOTIFICATION_ID = 1003
        private const val CHANNEL = "live_location_v2"
        private const val ACTION_STOP = "com.cove.chat.location.STOP"
        private const val ACTION_SAFE = "com.cove.chat.location.SAFE"
        private const val CHANNEL_SOS = "sos_active_v2"

        fun start(context: Context) {
            runCatching { ContextCompat.startForegroundService(context, Intent(context, LiveLocationService::class.java)) }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, LiveLocationService::class.java))
        }
    }
}
