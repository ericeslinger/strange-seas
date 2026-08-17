package com.pfooti.nightsky.data

import com.pfooti.nightsky.sky.NightPlanConfig
import com.pfooti.nightsky.sky.SiteLocation
import com.pfooti.nightsky.sky.ViewingMode
import com.pfooti.nightsky.tts.TtsVoiceConfig

/** Everything the user can change. Defaults describe a suburban South Bay backyard. */
data class UserSettings(
    /**
     * Sleep is the default: the app exists for someone lying in the dark with their eyes shut.
     * Stargazing tightens the sky filters and switches to scripts that tell you where to look.
     */
    val viewingMode: ViewingMode = ViewingMode.SLEEP,

    val useDeviceLocation: Boolean = true,
    val manualLatitude: Double = DEFAULT_LATITUDE,
    val manualLongitude: Double = DEFAULT_LONGITUDE,
    /** Spotify playlist/album URI, e.g. `spotify:playlist:...`. Blank means "don't touch music". */
    val musicUri: String = "",
    /**
     * What [musicUri] turned out to be, remembered so Settings can show the confirmed playlist
     * instead of a wall of identifier every time it opens. Blank when the lookup never succeeded —
     * the URI is still perfectly playable, we just could not put a name to it.
     */
    val musicTitle: String = "",
    val musicArtworkUrl: String = "",
    /**
     * Altitude floor. Sleep mode can sit much lower than stargazing mode: it only has to keep the
     * narration honest about what is genuinely up, not clear a rooftop.
     */
    val minAltitudeDegrees: Float = 10f,
    /** Faintest object worth narrating. Ignored in sleep mode, where nothing has to be visible. */
    val magnitudeLimit: Float = 7f,
    val maxNarrationsPerNight: Int = 10,
    val minGapMinutes: Int = 12,
    /** Narration level relative to full scale. The music bed ducks under it either way. */
    val narrationVolume: Float = 0.9f,
    /** Whether the bed ducks under a cue or stops for it. See [MusicUnderNarration]. */
    val musicUnderNarration: MusicUnderNarration = MusicUnderNarration.DUCK,

    // --- voice, all live-tunable because finding the right one is the point of the prototype ---
    /** `gemini` or `chirp`. Gemini is the product voice; Chirp is the fallback. */
    val ttsProvider: String = TtsVoiceConfig.DEFAULT_PROVIDER,
    /**
     * The server-side style prompt. Gemini's only pace and register control, since it ignores
     * speaking rate entirely — which is also why it is a name rather than the prompt itself.
     */
    val ttsStyle: String = TtsVoiceConfig.DEFAULT_STYLE,
    val ttsLanguageCode: String = TtsVoiceConfig.DEFAULT_LANGUAGE,
    val ttsVoiceName: String = TtsVoiceConfig.DEFAULT_VOICE,
    val ttsSpeakingRate: Float = 0.9f,

    /**
     * Testing only: hours added to real time so the whole pipeline can be exercised in daylight.
     *
     * A sleep app can only be tested after dark, which makes a daytime edit-run-listen loop
     * impossible — the planner correctly reports that nothing is up. Shifting the clock forward
     * lets the whole thing run at 3pm exactly as it would at 10pm.
     */
    val clockOffsetHours: Int = 0,
) {
    val manualSite: SiteLocation get() = SiteLocation(manualLatitude, manualLongitude)

    /**
     * The testing offset in milliseconds. Applied once, where the session reads its settings, so
     * the plan and the scheduler that waits on it can never disagree about what time it is.
     */
    val clockOffsetMillis: Long get() = clockOffsetHours * 3_600_000L

    val voiceConfig: TtsVoiceConfig
        get() = TtsVoiceConfig(
            provider = ttsProvider,
            languageCode = ttsLanguageCode,
            voiceName = ttsVoiceName,
            style = ttsStyle,
            speakingRate = ttsSpeakingRate,
        )

    fun toPlanConfig(recentlyNarratedIds: List<String>): NightPlanConfig = NightPlanConfig(
        mode = viewingMode,
        minAltitudeDegrees = minAltitudeDegrees.toDouble(),
        magnitudeLimit = magnitudeLimit.toDouble(),
        minGapMinutes = minGapMinutes,
        maxEvents = maxNarrationsPerNight,
        recentlyNarratedIds = recentlyNarratedIds,
    )

    companion object {
        /** Sunnyvale, CA — the location the initial design was written around. */
        const val DEFAULT_LATITUDE = 37.3688
        const val DEFAULT_LONGITUDE = -122.0363
    }
}
