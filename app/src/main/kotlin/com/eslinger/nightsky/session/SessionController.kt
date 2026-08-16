package com.eslinger.nightsky.session

import android.util.Log
import com.eslinger.nightsky.audio.DuckingAudioFocus
import com.eslinger.nightsky.data.NarrationHistoryStore
import com.eslinger.nightsky.data.SettingsRepository
import com.eslinger.nightsky.data.UserSettings
import com.eslinger.nightsky.location.LocationProvider
import com.eslinger.nightsky.music.MusicController
import com.eslinger.nightsky.narration.NarrationClip
import com.eslinger.nightsky.narration.NarrationLibrary
import com.eslinger.nightsky.narration.NarrationPlayer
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
    private val library: NarrationLibrary,
    private val player: NarrationPlayer,
    private val focus: DuckingAudioFocus,
    private val locationProvider: LocationProvider,
    private val musicFactory: () -> MusicController,
    private val scope: CoroutineScope,
    private val now: () -> Long = System::currentTimeMillis,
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
    suspend fun previewTonight(): Pair<SiteLocation, NightPlan> {
        val userSettings = settings.settings.first()
        val site = resolveSite(userSettings)
        val recent = history.snapshot()
        val plan = withContext(Dispatchers.Default) {
            engine.planNight(site, now(), userSettings.toPlanConfig(recent))
        }
        return site to plan
    }

    private suspend fun runNight() {
        _state.value = SessionState.Preparing

        val userSettings = settings.settings.first()
        val site = resolveSite(userSettings)
        val recent = history.snapshot()

        // Planning walks every catalog object across the whole night; keep it off the main thread.
        val plan = withContext(Dispatchers.Default) {
            engine.planNight(site, now(), userSettings.toPlanConfig(recent))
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
        val playable = plan.events.filter { library.hasClipFor(it.objectId) }.map { it.objectId }.toSet()

        _state.value = SessionState.Running(
            site = site,
            plan = plan,
            playableEventIds = playable,
            musicKind = music.kind,
        )

        try {
            startMusic(music, userSettings)
            for (event in plan.events) {
                waitUntil(event.timeUtcMillis)
                val narrated = narrate(event, userSettings.narrationVolume)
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

    private suspend fun waitUntil(utcMillis: Long) {
        // Chunked so a clock change or a long doze can't strand us in one enormous delay.
        while (true) {
            val remaining = utcMillis - now()
            if (remaining <= 0) return
            delay(minOf(remaining, MAX_SLEEP_MILLIS))
        }
    }

    /** Returns true if a clip actually played, which is what makes the night's history meaningful. */
    private suspend fun narrate(event: SkyEvent, volume: Float): Boolean {
        val clip: NarrationClip = library.clipFor(event.objectId, event.kind) ?: run {
            Log.i(TAG, "No narration bundled for ${event.objectId}; skipping its cue.")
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
            player.play(clip, volume)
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

    private fun resolveSite(userSettings: UserSettings): SiteLocation =
        if (userSettings.useDeviceLocation) {
            locationProvider.lastKnownLocation() ?: userSettings.manualSite
        } else {
            userSettings.manualSite
        }

    private companion object {
        const val TAG = "SessionController"

        /** Wake up at least this often so long waits stay responsive to cancellation. */
        const val MAX_SLEEP_MILLIS = 5 * 60_000L
    }
}
