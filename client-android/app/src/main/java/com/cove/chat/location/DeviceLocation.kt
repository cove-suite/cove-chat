package com.cove.chat.location

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import androidx.core.content.ContextCompat
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume

/** One position reading. [acc] is the accuracy radius in metres (0 when the device did not say). */
data class Fix(val lat: Double, val lng: Double, val acc: Double)

/**
 * Reads the device position with the platform [LocationManager] (no Google Play services, so it works on every
 * phone). Callers ask for permission only after a tap; nothing here prompts by itself.
 */
object DeviceLocation {
    val PERMISSIONS = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)

    /** True when either the precise or the approximate permission is granted. */
    fun hasPermission(context: Context): Boolean =
        PERMISSIONS.any { ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED }

    /** True when the person allowed precise location (not only approximate). */
    fun hasPrecise(context: Context): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

    /** Whether any location provider is switched on in the system settings. */
    fun providerEnabled(context: Context): Boolean {
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        return providers(lm).isNotEmpty()
    }

    private fun providers(lm: LocationManager): List<String> =
        listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER).filter { runCatching { lm.isProviderEnabled(it) }.getOrDefault(false) }

    fun Location.toFix() = Fix(latitude, longitude, if (hasAccuracy()) accuracy.toDouble() else 0.0)

    /** The most useful provider: GPS when on, else network. */
    fun pickProvider(lm: LocationManager): String? = providers(lm).firstOrNull()

    /**
     * One fresh position, or null when the permission is missing, location is off, or nothing arrived in [timeoutMs].
     * Falls back to a very recent last known position so a quick second tap does not wait for a new fix.
     */
    @SuppressLint("MissingPermission")
    suspend fun currentFix(context: Context, timeoutMs: Long = 15_000): Fix? {
        if (!hasPermission(context)) return null
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val provider = pickProvider(lm) ?: return null
        lm.getLastKnownLocation(provider)?.takeIf { System.currentTimeMillis() - it.time < 10_000 }?.let { return it.toFix() }
        return withTimeoutOrNull(timeoutMs) {
            suspendCancellableCoroutine { cont ->
                if (Build.VERSION.SDK_INT >= 30) {
                    val cancel = CancellationSignal()
                    cont.invokeOnCancellation { cancel.cancel() }
                    lm.getCurrentLocation(provider, cancel, ContextCompat.getMainExecutor(context)) { loc -> if (cont.isActive) cont.resume(loc?.toFix()) }
                } else {
                    val listener = object : LocationListener {
                        override fun onLocationChanged(location: Location) { lm.removeUpdates(this); if (cont.isActive) cont.resume(location.toFix()) }
                        @Deprecated("Deprecated in Java") override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
                        override fun onProviderEnabled(provider: String) {}
                        override fun onProviderDisabled(provider: String) {}
                    }
                    cont.invokeOnCancellation { lm.removeUpdates(listener) }
                    lm.requestLocationUpdates(provider, 0L, 0f, listener, context.mainLooper)
                }
            }
        }
    }
}
