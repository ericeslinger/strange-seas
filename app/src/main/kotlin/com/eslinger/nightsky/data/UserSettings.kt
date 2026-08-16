package com.eslinger.nightsky.data

import com.eslinger.nightsky.sky.NightPlanConfig
import com.eslinger.nightsky.sky.SiteLocation

/** Everything the user can change. Defaults describe a suburban South Bay backyard. */
data class UserSettings(
    val useDeviceLocation: Boolean = true,
    val manualLatitude: Double = DEFAULT_LATITUDE,
    val manualLongitude: Double = DEFAULT_LONGITUDE,
    /** Spotify playlist/album URI, e.g. `spotify:playlist:...`. Blank means "don't touch music". */
    val musicUri: String = "",
    val sessionHours: Float = 3f,
    val minAltitudeDegrees: Float = 25f,
    /** Faintest object worth narrating: lower for city skies, higher for a dark site. */
    val magnitudeLimit: Float = 7f,
    val maxNarrationsPerNight: Int = 10,
    val minGapMinutes: Int = 12,
    /** Narration level relative to full scale. The music bed ducks under it either way. */
    val narrationVolume: Float = 0.9f,
) {
    val manualSite: SiteLocation get() = SiteLocation(manualLatitude, manualLongitude)

    fun toPlanConfig(recentlyNarratedIds: List<String>): NightPlanConfig = NightPlanConfig(
        minAltitudeDegrees = minAltitudeDegrees.toDouble(),
        magnitudeLimit = magnitudeLimit.toDouble(),
        minGapMinutes = minGapMinutes,
        maxEvents = maxNarrationsPerNight,
        sessionDurationMillis = (sessionHours * 3_600_000L).toLong(),
        recentlyNarratedIds = recentlyNarratedIds,
    )

    companion object {
        /** Sunnyvale, CA — the location the initial design was written around. */
        const val DEFAULT_LATITUDE = 37.3688
        const val DEFAULT_LONGITUDE = -122.0363
    }
}
