package com.pfooti.nightsky.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.doublePreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.settingsStore: DataStore<Preferences> by preferencesDataStore(name = "settings")

/** Persists [UserSettings]. Reads fall back to the defaults for anything not yet written. */
class SettingsRepository(private val context: Context) {

    val settings: Flow<UserSettings> = context.settingsStore.data.map { prefs ->
        val defaults = UserSettings()
        UserSettings(
            useDeviceLocation = prefs[Keys.USE_DEVICE_LOCATION] ?: defaults.useDeviceLocation,
            manualLatitude = prefs[Keys.MANUAL_LATITUDE] ?: defaults.manualLatitude,
            manualLongitude = prefs[Keys.MANUAL_LONGITUDE] ?: defaults.manualLongitude,
            musicUri = prefs[Keys.MUSIC_URI] ?: defaults.musicUri,
            musicTitle = prefs[Keys.MUSIC_TITLE] ?: defaults.musicTitle,
            musicArtworkUrl = prefs[Keys.MUSIC_ARTWORK_URL] ?: defaults.musicArtworkUrl,
            minAltitudeDegrees = prefs[Keys.MIN_ALTITUDE] ?: defaults.minAltitudeDegrees,
            magnitudeLimit = prefs[Keys.MAGNITUDE_LIMIT] ?: defaults.magnitudeLimit,
            maxNarrationsPerNight = prefs[Keys.MAX_NARRATIONS] ?: defaults.maxNarrationsPerNight,
            minGapMinutes = prefs[Keys.MIN_GAP_MINUTES] ?: defaults.minGapMinutes,
            tours = prefs[Keys.TOURS] ?: defaults.tours,
            objectsPerTour = prefs[Keys.OBJECTS_PER_TOUR] ?: defaults.objectsPerTour,
            withinTourGapMinutes = prefs[Keys.WITHIN_TOUR_GAP] ?: defaults.withinTourGapMinutes,
            betweenTourGapMinutes = prefs[Keys.BETWEEN_TOUR_GAP] ?: defaults.betweenTourGapMinutes,
            narrationVolume = prefs[Keys.NARRATION_VOLUME] ?: defaults.narrationVolume,
            musicUnderNarration = prefs[Keys.MUSIC_UNDER_NARRATION]
                ?.let { name -> MusicUnderNarration.entries.firstOrNull { it.name == name } }
                ?: defaults.musicUnderNarration,
            // Absent means "the default register" — deliberately not defaulted to a name.
            voiceCluster = prefs[Keys.VOICE_CLUSTER],
            clockOffsetHours = prefs[Keys.CLOCK_OFFSET_HOURS] ?: defaults.clockOffsetHours,
        )
    }

    suspend fun update(transform: (UserSettings) -> UserSettings) {
        context.settingsStore.edit { prefs ->
            val current = UserSettings(
                useDeviceLocation = prefs[Keys.USE_DEVICE_LOCATION] ?: UserSettings().useDeviceLocation,
                manualLatitude = prefs[Keys.MANUAL_LATITUDE] ?: UserSettings().manualLatitude,
                manualLongitude = prefs[Keys.MANUAL_LONGITUDE] ?: UserSettings().manualLongitude,
                musicUri = prefs[Keys.MUSIC_URI] ?: UserSettings().musicUri,
                musicTitle = prefs[Keys.MUSIC_TITLE] ?: UserSettings().musicTitle,
                musicArtworkUrl = prefs[Keys.MUSIC_ARTWORK_URL] ?: UserSettings().musicArtworkUrl,
                minAltitudeDegrees = prefs[Keys.MIN_ALTITUDE] ?: UserSettings().minAltitudeDegrees,
                magnitudeLimit = prefs[Keys.MAGNITUDE_LIMIT] ?: UserSettings().magnitudeLimit,
                maxNarrationsPerNight = prefs[Keys.MAX_NARRATIONS] ?: UserSettings().maxNarrationsPerNight,
                minGapMinutes = prefs[Keys.MIN_GAP_MINUTES] ?: UserSettings().minGapMinutes,
                tours = prefs[Keys.TOURS] ?: UserSettings().tours,
                objectsPerTour = prefs[Keys.OBJECTS_PER_TOUR] ?: UserSettings().objectsPerTour,
                withinTourGapMinutes = prefs[Keys.WITHIN_TOUR_GAP] ?: UserSettings().withinTourGapMinutes,
                betweenTourGapMinutes = prefs[Keys.BETWEEN_TOUR_GAP] ?: UserSettings().betweenTourGapMinutes,
                narrationVolume = prefs[Keys.NARRATION_VOLUME] ?: UserSettings().narrationVolume,
                musicUnderNarration = prefs[Keys.MUSIC_UNDER_NARRATION]
                    ?.let { name -> MusicUnderNarration.entries.firstOrNull { it.name == name } }
                    ?: UserSettings().musicUnderNarration,
                voiceCluster = prefs[Keys.VOICE_CLUSTER],
                clockOffsetHours = prefs[Keys.CLOCK_OFFSET_HOURS] ?: UserSettings().clockOffsetHours,
            )
            val updated = transform(current)
            prefs[Keys.USE_DEVICE_LOCATION] = updated.useDeviceLocation
            prefs[Keys.MANUAL_LATITUDE] = updated.manualLatitude
            prefs[Keys.MANUAL_LONGITUDE] = updated.manualLongitude
            prefs[Keys.MUSIC_URI] = updated.musicUri
            prefs[Keys.MUSIC_TITLE] = updated.musicTitle
            prefs[Keys.MUSIC_ARTWORK_URL] = updated.musicArtworkUrl
            prefs[Keys.MIN_ALTITUDE] = updated.minAltitudeDegrees
            prefs[Keys.MAGNITUDE_LIMIT] = updated.magnitudeLimit
            prefs[Keys.MAX_NARRATIONS] = updated.maxNarrationsPerNight
            prefs[Keys.MIN_GAP_MINUTES] = updated.minGapMinutes
            prefs[Keys.TOURS] = updated.tours
            prefs[Keys.OBJECTS_PER_TOUR] = updated.objectsPerTour
            prefs[Keys.WITHIN_TOUR_GAP] = updated.withinTourGapMinutes
            prefs[Keys.BETWEEN_TOUR_GAP] = updated.betweenTourGapMinutes
            prefs[Keys.NARRATION_VOLUME] = updated.narrationVolume
            prefs[Keys.MUSIC_UNDER_NARRATION] = updated.musicUnderNarration.name
            // Null is a real state (use the default register), so it is a removal, not a write.
            updated.voiceCluster?.let { prefs[Keys.VOICE_CLUSTER] = it }
                ?: prefs.remove(Keys.VOICE_CLUSTER)
            prefs[Keys.CLOCK_OFFSET_HOURS] = updated.clockOffsetHours
        }
    }

    private object Keys {
        val USE_DEVICE_LOCATION = booleanPreferencesKey("use_device_location")
        val MANUAL_LATITUDE = doublePreferencesKey("manual_latitude")
        val MANUAL_LONGITUDE = doublePreferencesKey("manual_longitude")
        val MUSIC_URI = stringPreferencesKey("music_uri")
        val MUSIC_TITLE = stringPreferencesKey("music_title")
        val MUSIC_ARTWORK_URL = stringPreferencesKey("music_artwork_url")
        val MIN_ALTITUDE = floatPreferencesKey("min_altitude")
        val MAGNITUDE_LIMIT = floatPreferencesKey("magnitude_limit")
        val MAX_NARRATIONS = intPreferencesKey("max_narrations")
        val MIN_GAP_MINUTES = intPreferencesKey("min_gap_minutes")
        val TOURS = booleanPreferencesKey("tours")
        val OBJECTS_PER_TOUR = intPreferencesKey("objects_per_tour")
        val WITHIN_TOUR_GAP = intPreferencesKey("within_tour_gap_minutes")
        val BETWEEN_TOUR_GAP = intPreferencesKey("between_tour_gap_minutes")
        val NARRATION_VOLUME = floatPreferencesKey("narration_volume")
        val MUSIC_UNDER_NARRATION = stringPreferencesKey("music_under_narration")
        // The retired tts_provider/tts_style/tts_voice/tts_speaking_rate keys — and, since N6,
        // viewing_mode — may linger in old stores; nothing reads them and that is fine.
        //
        // tts_language is retired DELIBERATELY (2026-08-21): the old voice-picker UI could
        // store a device-locale-flavoured tag (a real phone carried "en-IN"), and with no UI
        // left to change it, that value silently emptied every listScripts call — the corpus is
        // en-US and language is an exact filter. The walkthrough's "clean empty catalogue"
        // mystery was exactly this. Until a real language feature exists, the in-code default
        // is the only source of truth.
        val VOICE_CLUSTER = stringPreferencesKey("voice_cluster")
        val CLOCK_OFFSET_HOURS = intPreferencesKey("clock_offset_hours")
    }
}
