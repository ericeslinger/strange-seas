package com.pfooti.nightsky.session

import android.util.Log
import com.pfooti.nightsky.audio.DuckingAudioFocus
import com.pfooti.nightsky.data.NarrationHistoryStore
import com.pfooti.nightsky.data.MusicUnderNarration
import com.pfooti.nightsky.data.SettingsRepository
import com.pfooti.nightsky.data.UserSettings
import com.pfooti.nightsky.location.LocationProvider
import com.pfooti.nightsky.music.MusicController
import com.pfooti.nightsky.narration.ScriptCatalog
import com.pfooti.nightsky.narration.ScriptMeta
import com.pfooti.nightsky.narration.NarrationPlayer
import com.pfooti.nightsky.tts.NarrationSynthesizer
import com.pfooti.nightsky.tts.TtsException
import com.pfooti.nightsky.sky.NightPlan
import com.pfooti.nightsky.sky.SiteLocation
import com.pfooti.nightsky.sky.SkyEngine
import com.pfooti.nightsky.sky.SkyEvent
import com.pfooti.nightsky.sky.ViewingMode
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File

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
    private val catalog: ScriptCatalog,
    private val synthesizer: NarrationSynthesizer,
    private val player: NarrationPlayer,
    private val focus: DuckingAudioFocus,
    private val locationProvider: LocationProvider,
    private val musicFactory: () -> MusicController,
    private val scope: CoroutineScope,
    /** Real wall-clock time. The testing offset is applied on top, per session, from settings. */
    private val realNow: () -> Long = System::currentTimeMillis,
    /** The N12 on-device-voice test rig, or null where it does not exist (unit tests). Temporary. */
    private val localVoice: LocalVoice? = null,
) {

    /** The two halves the "generate locally" gesture needs: the words, and a device render. */
    interface LocalVoice {
        suspend fun fetchText(scriptId: String): String
        suspend fun render(scriptId: String, text: String): Result<File>
    }

    private val _state = MutableStateFlow<SessionState>(SessionState.Idle)
    val state: StateFlow<SessionState> = _state.asStateFlow()

    private val _preview = MutableStateFlow<PreviewNarration?>(null)
    val previewNarration: StateFlow<PreviewNarration?> = _preview.asStateFlow()

    private var job: Job? = null
    private var previewJob: Job? = null

    /** The bed for the night in progress, or null when nothing is running. */
    private var music: MusicController? = null

    /**
     * Serialises the speaking half of a narration — taking focus, playing, giving focus back.
     *
     * Needed because [narrateNow] lets a long-press start a clip at a moment of the user's
     * choosing, which can land on top of a scheduled cue. Two clips holding ducking focus at once
     * would bounce the music bed and hand one ExoPlayer two media items. Synthesis stays outside
     * the lock: it is pure network work, so a preview rendering does not delay a real cue.
     */
    private val speaking = Mutex()

    fun start() {
        if (job?.isActive == true) return
        job = scope.launch { runNight() }
    }

    fun stop() {
        job?.cancel()
        job = null
        cancelPreview()
        _state.value = SessionState.Idle
    }

    /**
     * Play an event's narration immediately, whatever the clock says.
     *
     * A testing affordance, reached by long-pressing a row in the timeline. It goes through the
     * same synthesise → duck → play path as a scheduled cue on purpose: that path is precisely what
     * is being tuned, so a preview that bypassed it would prove nothing about the real thing.
     *
     * It deliberately does *not* record history or mark the cue complete. A previewed object is
     * still owed its real cue tonight, and counting an audition against the variety pass would
     * quietly change what tomorrow's sky offers.
     */
    fun narrateNow(event: SkyEvent) {
        val previous = previewJob
        previewJob = scope.launch {
            // Join rather than just cancel: otherwise the outgoing job's cleanup can race ahead and
            // clear the state this one is about to set.
            previous?.cancelAndJoin()
            previewNarration(event)
        }
    }

    /**
     * The N12 listening-test twin of [narrateNow] — TEMPORARY. Same states, same duck/play path,
     * but the audio comes from the phone's own TextToSpeech, so a cue can be A/B'd against the
     * cloud voice on the same row. Like a preview it records no history.
     */
    fun narrateLocallyNow(event: SkyEvent) {
        val voice = localVoice ?: return
        val previous = previewJob
        previewJob = scope.launch {
            previous?.cancelAndJoin()
            previewLocalNarration(event, voice)
        }
    }

    private suspend fun previewLocalNarration(event: SkyEvent, voice: LocalVoice) {
        val userSettings = settings.settings.first()
        val script = catalog.scriptFor(event.objectId, event.kind, ViewingMode.SLEEP) ?: run {
            _preview.value = PreviewNarration.Failed(
                event,
                "No sleep script for ${event.displayName} yet.",
            )
            return
        }

        _preview.value = PreviewNarration.Synthesising(event)
        val audio = runCatching { voice.fetchText(script.id) }
            .mapCatching { text -> voice.render(script.id, text).getOrThrow() }
            .getOrElse { error ->
                Log.w(TAG, "Could not render ${script.id} on device", error)
                _preview.value = PreviewNarration.Failed(
                    event,
                    (error as? TtsException)?.userMessage
                        ?: error.message ?: "Could not render on this device.",
                )
                return
            }

        _preview.value = PreviewNarration.Speaking(event)
        try {
            playUnderFocus(audio, userSettings)
        } finally {
            _preview.update { current -> if (current is PreviewNarration.Speaking) null else current }
        }
    }

    /**
     * Hold the night where it is. Any clip in progress is cut off immediately — with the earbuds
     * gone the audio has already fallen back to the phone's speaker, so finishing the sentence
     * means playing it out loud to the room.
     */
    fun pause(reason: String) {
        _state.update { current ->
            if (current is SessionState.Running && !current.isPaused) {
                Log.i(TAG, "Pausing: $reason")
                current.copy(isPaused = true, pauseReason = reason)
            } else {
                current
            }
        }
    }

    fun resume() {
        _state.update { current ->
            if (current is SessionState.Running && current.isPaused) {
                Log.i(TAG, "Resuming")
                current.copy(isPaused = false, pauseReason = null)
            } else {
                current
            }
        }
    }

    /** Suspends while the night is paused. Returns immediately when it is not. */
    private suspend fun awaitResumed() {
        _state.first { it !is SessionState.Running || !it.isPaused }
    }

    fun cancelPreview() {
        previewJob?.cancel()
        previewJob = null
        _preview.value = null
    }

    private suspend fun previewNarration(event: SkyEvent) {
        val userSettings = settings.settings.first()

        // Mode is a hard filter, so an object with only a stargazing script is genuinely silent in
        // sleep mode. Say so — the row already reads "no narration yet", but a long-press that did
        // nothing at all would look like a failure of this feature rather than a missing script.
        val script = catalog.scriptFor(event.objectId, event.kind, ViewingMode.SLEEP) ?: run {
            _preview.value = PreviewNarration.Failed(
                event,
                "No sleep script for ${event.displayName} yet.",
            )
            return
        }

        _preview.value = PreviewNarration.Synthesising(event)
        val audio = synthesizer.audioFor(script.id, script.revision, userSettings.voiceSelection).getOrElse { error ->
            Log.w(TAG, "Could not synthesise preview of ${script.id}", error)
            _preview.value = PreviewNarration.Failed(
                event,
                (error as? TtsException)?.userMessage ?: error.message ?: "Could not synthesise.",
            )
            return
        }

        _preview.value = PreviewNarration.Speaking(event)
        try {
            playUnderFocus(audio, userSettings)
        } finally {
            // Runs on cancellation too — a second long-press, or Stop. Only clear our own state:
            // by now the replacing job may already have moved the flow on to its event.
            _preview.update { current -> if (current is PreviewNarration.Speaking) null else current }
        }
    }

    /** Recomputes tonight's plan without starting playback — for the "what's up tonight" preview. */
    suspend fun previewTonight(): Pair<ResolvedSite, NightPlan> {
        val userSettings = settings.settings.first()
        val resolved = resolveSite(userSettings)
        val recent = history.snapshot()
        val plan = withContext(Dispatchers.Default) {
            engine.planNight(resolved.site, now(userSettings), userSettings.toPlanConfig(recent))
        }
        // What the Tonight screen is about to render, in one line — including the language the
        // catalogue was fetched for, which the walkthrough could not establish from the server
        // side because Cloud Run logs metadata only, never request params (PROGRESS §3, tabled).
        Log.i(
            TAG,
            "Preview: ${plan.events.size} cues, dark=${plan.hasDarkness}, " +
                "site=${resolved.source} ${"%.2f".format(resolved.site.latitudeDegrees)}/" +
                "${"%.2f".format(resolved.site.longitudeDegrees)}, " +
                "language=${userSettings.ttsLanguageCode}",
        )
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

        // Held on the instance, not just locally, so a cue can stop and restart the bed around
        // itself. Cleared in the finally below: a stale controller here would have every later
        // preview trying to pause a disconnected Spotify.
        val music = musicFactory().also { this.music = it }
        val playable = plan.events
            .filter { catalog.hasScriptFor(it.objectId, ViewingMode.SLEEP) }
            .map { it.objectId }
            .toSet()

        // The one line that says a night actually started, and how much of it will be audible.
        // Everything on this path logged only its failures before, so a healthy session produced
        // total silence in logcat and the filter in docs/sideloading.md returned nothing — which
        // is what made the 2026-08-20 walkthrough ambiguous until the Cloud Run logs settled it.
        Log.i(
            TAG,
            "Night started: ${plan.events.size} cues, ${playable.size} with a " +
                "sleep script, dark until ${plan.windowEndUtcMillis}, " +
                "music=${music.kind}",
        )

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

                // A pause can outlast a cue. The sky does not wait with us, so anything that has
                // slid well past its moment is dropped rather than narrated late — telling a
                // half-asleep person to picture something that set an hour ago is worse than
                // saying nothing. It stays uncompleted, so it is a fresh candidate tomorrow.
                awaitResumed()
                val lateness = now(userSettings) - event.timeUtcMillis
                if (lateness > LATE_CUE_GRACE_MILLIS) {
                    Log.i(TAG, "Skipping ${event.objectId}: ${lateness / 60_000}min late after a pause")
                    continue
                }

                val narrated = narrateInterruptibly(event, userSettings)
                markComplete(event, narrated)
            }
        } finally {
            // Runs on cancellation too, so a stopped session never leaves the bed ducked.
            focus.abandon()
            music.disconnect()
            this.music = null
        }

        Log.i(TAG, "Night finished; the bed is handed back and the focus released.")
        _state.value = SessionState.Idle
    }

    private suspend fun startMusic(music: MusicController, userSettings: UserSettings) {
        if (userSettings.musicUri.isBlank() || !music.isAvailable()) return
        // Catching Throwable, not just relying on the Result: the Spotify SDK is a hand-dropped
        // .aar with no POM, so a missing dependency of *its* own surfaces as NoClassDefFoundError.
        // That is an Error, so it sails straight past `Result` and killed the whole app — on a
        // phone that is meant to be running unattended all night. The bed is the optional part of
        // this product; the narration is not.
        try {
            music.connect()
                .onSuccess { music.playLoop(userSettings.musicUri) }
                .onFailure { Log.w(TAG, "Continuing without music control", it) }
        } catch (cancellation: CancellationException) {
            throw cancellation // Never swallow this: it is how stopping the night works.
        } catch (error: Throwable) {
            Log.w(TAG, "Music controller failed outright; carrying on in silence", error)
        }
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
        val script = catalog.scriptFor(next.objectId, next.kind, ViewingMode.SLEEP) ?: return
        scope.launch { synthesizer.prefetch(script.id, script.revision, userSettings.voiceSelection) }
    }

    /**
     * Narrates [event], abandoning the clip part-way through if the night is paused mid-sentence.
     *
     * The watcher is a sibling coroutine rather than a check before playing, because the headphones
     * usually go *during* a narration — that is the whole point of the feature.
     */
    private suspend fun narrateInterruptibly(event: SkyEvent, userSettings: UserSettings): Boolean =
        coroutineScope {
            val narration = async { narrate(event, userSettings) }
            val interrupt = launch {
                _state.first { it is SessionState.Running && it.isPaused }
                narration.cancel()
            }
            // Cancelling the clip is a normal outcome here, not a failure: it means "paused", and
            // the night carries on. A cancellation of the whole session is rethrown by the
            // enclosing coroutineScope on the way out, so it cannot be swallowed here.
            val spoke = runCatching { narration.await() }.getOrDefault(false)
            interrupt.cancel()
            spoke
        }

    /** Returns true if a clip actually played, which is what makes the night's history meaningful. */
    private suspend fun narrate(event: SkyEvent, userSettings: UserSettings): Boolean {
        val script: ScriptMeta = catalog.scriptFor(
            event.objectId,
            event.kind,
            ViewingMode.SLEEP,
        ) ?: run {
            Log.i(TAG, "No sleep script for ${event.objectId}; skipping its cue.")
            return false
        }

        // Synthesis happens before audio focus is taken: ducking the music for the seconds it takes
        // to call Google would put a hole in the bed with nothing in it.
        val audio = synthesizer.audioFor(script.id, script.revision, userSettings.voiceSelection).getOrElse { error ->
            Log.w(TAG, "Could not synthesise ${script.id}", error)
            _state.update { current ->
                if (current is SessionState.Running) {
                    current.copy(lastError = (error as? TtsException)?.userMessage ?: error.message)
                } else {
                    current
                }
            }
            return false
        }

        _state.update { current ->
            if (current is SessionState.Running) current.copy(nowNarrating = event) else current
        }
        Log.i(TAG, "Narrating ${event.objectId} as ${script.id} rev ${script.revision} (${event.kind})")
        return try {
            playUnderFocus(audio, userSettings)
        } finally {
            _state.update { current ->
                if (current is SessionState.Running) current.copy(nowNarrating = null) else current
            }
        }
    }

    /**
     * Takes ducking focus, plays one clip to the end, and gives the focus back.
     *
     * Focus is held across the whole clip rather than per-play so the music bed doesn't bounce back
     * up mid-thought. See [speaking] for why this is serialised.
     */
    private suspend fun playUnderFocus(audio: File, userSettings: UserSettings): Boolean =
        speaking.withLock {
            if (!focus.request()) {
                Log.i(TAG, "Audio focus denied (call or alarm?); skipping this clip.")
                return@withLock false
            }
            // Only the app that owns the music can make the music quieter, and the one depth
            // control App Remote offers is a full stop. Ducking is still the default; this is for
            // when the system's chosen depth leaves the bed too loud under the words.
            val bed = music.takeIf { userSettings.musicUnderNarration == MusicUnderNarration.PAUSE }
            try {
                bed?.pause()
                player.play(audio, userSettings.narrationVolume)
            } finally {
                focus.abandon()
                // NonCancellable because this runs on cancellation too — pausing the session cuts
                // the clip off mid-sentence — and a cancelled coroutine cannot suspend. Without it
                // the bed would simply stay stopped for the rest of the night.
                if (bed != null) withContext(NonCancellable) { bed.resume() }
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

        /**
         * How late a cue may be and still be worth saying. Generous enough to absorb a brief
         * pause, short enough that a cue never contradicts the sky: objects move about 2.5° in
         * ten minutes, well inside the resolution of "high in the south".
         */
        const val LATE_CUE_GRACE_MILLIS = 10 * 60_000L

    }
}
