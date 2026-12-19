package com.cove.chat.sos

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import com.cove.chat.MainActivity
import com.cove.chat.ui.components.t

/**
 * The quick-settings tile "SOS". A tap opens Cove on the send flow, where the 2 second hold and the 5 second countdown
 * still apply: the tile itself never sends anything. On a locked phone the person unlocks first.
 */
class SosTileService : TileService() {
    override fun onStartListening() {
        qsTile?.apply {
            state = if (SosManager.isActive) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
            label = t("SOS")
            if (Build.VERSION.SDK_INT >= 29) subtitle = if (SosManager.isActive) t("On") else null
            updateTile()
        }
    }

    override fun onClick() {
        if (isLocked) unlockAndRun { openFlow() } else openFlow()
    }

    private fun openFlow() {
        val intent = Intent(this, MainActivity::class.java).setAction(SosNotifier.ACTION_SEND)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        if (Build.VERSION.SDK_INT >= 34) {
            startActivityAndCollapse(PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }
}
