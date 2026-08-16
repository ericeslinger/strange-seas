package com.eslinger.nightsky.location

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Build
import androidx.core.content.ContextCompat
import com.eslinger.nightsky.sky.SiteLocation

/**
 * Supplies the observer's position.
 *
 * Deliberately uses the platform [LocationManager] rather than Play Services: the sky is identical
 * across a whole metro area, so a stale last-known fix is not merely acceptable, it is the right
 * answer. Nothing here ever asks for a live fix.
 */
class LocationProvider(private val context: Context) {

    fun hasPermission(): Boolean = PERMISSIONS.any { permission ->
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
    }

    /** The most recent fix any provider happens to have, or null if there is none. */
    fun lastKnownLocation(): SiteLocation? {
        if (!hasPermission()) return null
        val manager = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return null
        return try {
            PROVIDERS
                .mapNotNull { provider ->
                    if (manager.isProviderEnabled(provider)) manager.getLastKnownLocation(provider) else null
                }
                .maxByOrNull { it.time }
                ?.let { SiteLocation(it.latitude, it.longitude, it.altitude) }
        } catch (_: SecurityException) {
            // Permission revoked between the check and the call.
            null
        } catch (_: IllegalArgumentException) {
            // Provider not present on this device (common on stripped-down emulator images).
            null
        }
    }

    private companion object {
        val PERMISSIONS = listOf(
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.ACCESS_FINE_LOCATION,
        )

        val PROVIDERS = buildList {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) add(LocationManager.FUSED_PROVIDER)
            add(LocationManager.GPS_PROVIDER)
            add(LocationManager.NETWORK_PROVIDER)
            add(LocationManager.PASSIVE_PROVIDER)
        }
    }
}
