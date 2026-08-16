package com.eslinger.nightsky.session

import android.util.Log
import com.eslinger.nightsky.audio.DuckingAudioFocus
import com.eslinger.nightsky.data.NarrationHistoryStore
import com.eslinger.nightsky.data.SettingsRepository
import com.eslinger.nightsky.data.UserSettings
import com.eslinger.nightsky.location.LocationProvider
import com.eslinger.nightsky.music.MusicController
import com.eslinger.nightsky.narration.NarrationScript
import com.eslinger.nightsky.narration.NarrationScriptLibrary
import com.eslinger.nightsky.narration.NarrationPlayer
import com.eslinger.nightsky.tts.NarrationSynthesizer
import com.eslinger.nightsky.tts.TtsException
import com.eslinger.nightsky.sky.NightPlan
import com.eslinger.nightsky.sky.SiteLocation
import com.eslinger.nightsky.sky.SkyEngine
import com.eslinger.nightsky.sky.SkyEvent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Runs one night: work out what is up, start the music bed, then sit on the timeline and duck a
 * narration in at each cue.
 *
 * Lives at application scope (not in a ViewModel) because the night has to keep running while the
 * screen is off — [SleepSessionService] is what keeps the process alive around it.
 */
class SessionController(
    private val engine: SkyEngine,
    private val settings: SettingsRepository,
    private val history: NarrationHistoryStore,
    private val library: NarrationScriptLibrary,
    private val synthesizer: NarrationSynthesizer,
    private val player: NarrationPlayer,
    private val focus: DuckingAudioFocus,
    private val locationProvider: LocationProvider,
    private val musicFactory: () -> MusicController,
    private val scope: CoroutineScope,
    /** Real wall-clock time. The testing offset is applied on top, per session, from settings. */
    private val realNow: () -> Long = System::currentTimeMillis,
) {

    private val _state = MutableStateFlow<SessionState>(SessionState.Idle)
    val state: StateFlow<SessionState> = _state.asStateFlow()

    private var job: Job? = null

    fun start() {
        if (job?.isActive == true) return
        job = scope.launch { runNight() }
    }

    fun stop() {
        job?.cancel()
        job = null
        _state.value = SessionState.Idle
    }

    /** Recomputes tonight's plan without starting playback — for the "what's up tonight" preview. */
    suspend fun previewTonight(): Pair<ResolvedSite, NightPlan> {
        val userSettings = settings.settings.first()
        val resolved = resolveSite(userSettings)
        val recent = history.snapshot()
        val plan = withContext(Dispatchers.Default) {
            engine.planNight(resolved.site, now(userSettings), userSettings.toPlanConfig(recent))
        }
        return resolved to plan
    }

    /**
     * "Now" as the app understands it: real time plus the testing offset.
     *
     * Taking the offset from the same settings snapshot the plan was built from is what keeps the
     * scheduler honest. Reading it from shared mutable state instead would let a plan computed at
     * one offset be waited on at another, and cues would fire at the wrong moment.
     */
    private fun now(userSettings: UserSettings): Long = realNow() + userSettings.clockOffsetMillis

    private suspend fun runNight() {
        _state.value = SessionState.Preparing

        val userSettings = settings.settings.first()
        val resolved = resolveSite(userSettings)
        val recent = history.snapshot()

        // Planning walks every catalog object across the whole night; keep it off the main thread.
        val plan = withContext(Dispatchers.Default) {
            engine.planNight(resolved.site, now(userSettings), userSettings.toPlanConfig(recent))
        }

        if (!plan.hasDarkness) {
            _state.value = SessionState.Failed("The sky never gets dark enough here tonight.")
            return
        }
        if (plan.events.isEmpty()) {
            _state.value = SessionState.Failed("Nothing in the catalogue clears the horizon tonight.")
            return
        }

        val music = musicFactory()
        val playable = plan.events
            .filter { library.hasScriptFor(it.objectId, userSettings.viewingMode) }
            .map { it.objectId }
            .toSet()

        _state.value = SessionState.Running(
            site = resolved,
            plan = plan,
            playableEventIds = playable,
            musicKind = music.kind,
        )

        try {
            startMusic(music, userSettings)
            // The loop below only ever prefetches the *next* cue, which leaves the first one
            // synthesising at the moment it is due. Observed on a real run: the opening narration
            // arrived several seconds late while every later one was instant.
            prefetch(plan.events.firstOrNull(), userSettings)
            for ((index, event) in plan.events.withIndex()) {
                // Synthesis takes a few seconds, so get the next cue rendering while this one is
                // still waiting. By the time a cue fires its audio is almost always already cached.
                prefetch(plan.events.getOrNull(index + 1), userSettings)
                waitUntil(event.timeUtcMillis, userSettings)
                val narrated = narrate(event, userSettings)
                markComplete(event, narrated)
            }
        } finally {
            // Runs on cancellation too, so a stopped session never leaves the bed ducked.
            focus.abandon()
            music.disconnect()
        }

        _state.value = SessionState.Idle
    }

    private suspend fun startMusic(music: MusicController, userSettings: UserSettings) {
        if (userSettings.musicUri.isBlank() || !music.isAvailable()) return
        music.connect()
            .onSuccess { music.playLoop(userSettings.musicUri) }
            .onFailure { Log.w(TAG, "Continuing without music control", it) }
    }

    private suspend fun waitUntil(utcMillis: Long, userSettings: UserSettings) {
        // Chunked so a clock change or a long doze can't strand us in one enormous delay.
        while (true) {
            val remaining = utcMillis - now(userSettings)
            if (remaining <= 0) return
            delay(minOf(remaining, MAX_SLEEP_MILLIS))
        }
    }

    /** Renders the next cue's audio ahead of time so its moment isn't spent waiting on the network. */
    private suspend fun prefetch(event: SkyEvent?, userSettings: UserSettings) {
        val next = event ?: return
        val script = library.scriptFor(next.objectId, next.kind, userSettings.viewingMode) ?: return
        scope.launch { synthesizer.prefetch(script.text, userSettings.voiceConfig) }
    }

    /** Returns true if a clip actually played, which is what makes the night's history meaningful. */
    private suspend fun narrate(event: SkyEvent, userSettings: UserSettings): Boolean {
        val script: NarrationScript = library.scriptFor(
            event.objectId,
            event.kind,
            userSettings.viewingMode,
        ) ?: run {
            Log.i(TAG, "No ${userSettings.viewingMode} script for ${event.objectId}; skipping its cue.")
            return false
        }

        // Synthesis happens before audio focus is taken: ducking the music for the seconds it takes
        // to call Google would put a hole in the bed with nothing in it.
        val audio = synthesizer.audioFor(script.text, userSettings.voiceConfig).getOrElse { error ->
            Log.w(TAG, "Could not synthesise ${script.sourceName}", error)
            _state.update { current ->
                if (current is SessionState.Running) {
                    current.copy(lastError = (error as? TtsException)?.userMessage ?: error.message)
                } else {
                    current
                }
            }
            return false
        }

        // Ducking focus is held across the whole cue so the bed doesn't bounce back up mid-thought.
        if (!focus.request()) {
            Log.i(TAG, "Audio focus denied (call or alarm?); skipping ${event.objectId}.")
            return false
        }
        return try {
            _state.update { current ->
                if (current is SessionState.Running) current.copy(nowNarrating = event) else current
            }
            player.play(audio, userSettings.narrationVolume)
        } finally {
            focus.abandon()
            _state.update { current ->
                if (current is SessionState.Running) current.copy(nowNarrating = null) else current
            }
        }
    }

    private suspend fun markComplete(event: SkyEvent, narrated: Boolean) {
        // Only a cue that actually spoke counts against the variety pass — a skipped one should
        // still be a fresh candidate tomorrow.
        if (narrated) history.recordNarrated(event.objectId)
        _state.update { current ->
            if (current is SessionState.Running) {
                current.copy(completedObjectIds = current.completedObjectIds + event.objectId)
            } else {
                current
            }
        }
    }

    /**
     * Works out where the listener is, and reports whether that actually came from the device.
     *
     * The provider only reads a last-known fix and never requests a live one, so on a phone that
     * hasn't located itself recently it returns nothing and we quietly fall back to the saved
     * coordinates. Observed on a fresh emulator: the app planned Sunnyvale's sky with no hint that
     * it had ignored the device. Silently narrating the wrong sky is the one thing this app must
     * not do, so the provenance travels with the location and the UI says which it used.
     */
    private fun resolveSite(userSettings: UserSettings): ResolvedSite {
        if (!userSettings.useDeviceLocation) {
            return ResolvedSite(userSettings.manualSite, source = LocationSource.SAVED)
        }
        val fromDevice = locationProvider.lastKnownLocation()
        return if (fromDevice != null) {
            ResolvedSite(fromDevice, source = LocationSource.DEVICE)
        } else {
            ResolvedSite(userSettings.manualSite, source = LocationSource.FALLBACK)
        }
    }

    private companion object {
        const val TAG = "SessionController"

        /** Wake up at least this often so long waits stay responsive to cancellation. */
        const val MAX_SLEEP_MILLIS = 5 * 60_000L
    }
}
