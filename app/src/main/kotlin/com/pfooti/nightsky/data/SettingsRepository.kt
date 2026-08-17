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
import com.pfooti.nightsky.sky.ViewingMode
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
            narrationVolume = prefs[Keys.NARRATION_VOLUME] ?: defaults.narrationVolume,
            musicUnderNarration = prefs[Keys.MUSIC_UNDER_NARRATION]
                ?.let { name -> MusicUnderNarration.entries.firstOrNull { it.name == name } }
                ?: defaults.musicUnderNarration,
            viewingMode = prefs[Keys.VIEWING_MODE]
                ?.let { name -> ViewingMode.entries.firstOrNull { it.name == name } }
                ?: defaults.viewingMode,
            ttsProvider = prefs[Keys.TTS_PROVIDER] ?: defaults.ttsProvider,
            ttsStyle = prefs[Keys.TTS_STYLE] ?: defaults.ttsStyle,
            ttsLanguageCode = prefs[Keys.TTS_LANGUAGE] ?: defaults.ttsLanguageCode,
            ttsVoiceName = prefs[Keys.TTS_VOICE] ?: defaults.ttsVoiceName,
            ttsSpeakingRate = prefs[Keys.TTS_RATE] ?: defaults.ttsSpeakingRate,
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
                narrationVolume = prefs[Keys.NARRATION_VOLUME] ?: UserSettings().narrationVolume,
                musicUnderNarration = prefs[Keys.MUSIC_UNDER_NARRATION]
                    ?.let { name -> MusicUnderNarration.entries.firstOrNull { it.name == name } }
                    ?: UserSettings().musicUnderNarration,
                viewingMode = prefs[Keys.VIEWING_MODE]
                    ?.let { name -> ViewingMode.entries.firstOrNull { it.name == name } }
                    ?: UserSettings().viewingMode,
                ttsProvider = prefs[Keys.TTS_PROVIDER] ?: UserSettings().ttsProvider,
                ttsStyle = prefs[Keys.TTS_STYLE] ?: UserSettings().ttsStyle,
                ttsLanguageCode = prefs[Keys.TTS_LANGUAGE] ?: UserSettings().ttsLanguageCode,
                ttsVoiceName = prefs[Keys.TTS_VOICE] ?: UserSettings().ttsVoiceName,
                ttsSpeakingRate = prefs[Keys.TTS_RATE] ?: UserSettings().ttsSpeakingRate,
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
            prefs[Keys.NARRATION_VOLUME] = updated.narrationVolume
            prefs[Keys.MUSIC_UNDER_NARRATION] = updated.musicUnderNarration.name
            prefs[Keys.VIEWING_MODE] = updated.viewingMode.name
            prefs[Keys.TTS_PROVIDER] = updated.ttsProvider
            prefs[Keys.TTS_STYLE] = updated.ttsStyle
            prefs[Keys.TTS_LANGUAGE] = updated.ttsLanguageCode
            prefs[Keys.TTS_VOICE] = updated.ttsVoiceName
            prefs[Keys.TTS_RATE] = updated.ttsSpeakingRate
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
        val NARRATION_VOLUME = floatPreferencesKey("narration_volume")
        val MUSIC_UNDER_NARRATION = stringPreferencesKey("music_under_narration")
        val VIEWING_MODE = stringPreferencesKey("viewing_mode")
        val TTS_PROVIDER = stringPreferencesKey("tts_provider")
        val TTS_STYLE = stringPreferencesKey("tts_style")
        val TTS_LANGUAGE = stringPreferencesKey("tts_language")
        val TTS_VOICE = stringPreferencesKey("tts_voice")
        val TTS_RATE = floatPreferencesKey("tts_speaking_rate")
        val CLOCK_OFFSET_HOURS = intPreferencesKey("clock_offset_hours")
    }
}
