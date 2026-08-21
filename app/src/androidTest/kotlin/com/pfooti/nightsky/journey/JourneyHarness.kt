package com.pfooti.nightsky.journey

import androidx.test.platform.app.InstrumentationRegistry
import com.pfooti.nightsky.AppContainer
import com.pfooti.nightsky.NightSkyApplication
import com.pfooti.nightsky.data.UserSettings
import com.pfooti.nightsky.sky.NightPlan
import kotlinx.coroutines.runBlocking
import java.util.Calendar
import java.util.TimeZone

/**
 * Sets the app up for one journey, with the outside world replaced.
 *
 * The point of a journey test here is that *the app's own machinery runs*: real planning, real
 * script selection, real caching, real audio focus, the real session state machine. Only the three
 * boundaries in [AppContainer.Fakes] are substituted. If a test needs to fake anything else, that
 * is usually a sign the thing being tested is not the thing being asserted.
 */
class JourneyHarness {

    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val application =
        instrumentation.targetContext.applicationContext as NightSkyApplication

    val speech = FakeSpeechApi(fixtureAudio(instrumentation.context))
    val music = FakeMusicController()

    /** Already signed in: every journey but sign-in itself begins on the far side of the gate. */
    private var signedOut = false
    val accounts by lazy { if (signedOut) FakeAccounts(signedInAs = null) else FakeAccounts() }

    /**
     * Starts an hour before this evening's dusk, so a plan exists and the first cue is not
     * immediately due. Individual tests move it.
     */
    val clock = FakeClock(anHourBeforeDuskTonight())

    lateinit var container: AppContainer
        private set

    /**
     * Installs the fakes and puts settings into a known state.
     *
     * Location is set by hand rather than faked: `useDeviceLocation = false` with explicit
     * coordinates is a configuration a real user can choose, so the test exercises a supported path
     * instead of a test-only one. It also makes the sky deterministic, which matters — a plan built
     * from wherever the emulator thinks it is would give different cues on different machines.
     */
    fun start(settings: (UserSettings) -> UserSettings = { it }) {
        container = AppContainer(
            application,
            AppContainer.Fakes(
                speech = speech,
                musicFactory = { music },
                realNow = clock::now,
                // The emulator has no Spotify, and the Music settings panel branches on that —
                // without this it shows "Spotify isn't installed" instead of the playlist.
                musicUnavailableReason = { null },
                accounts = accounts,
            ),
        )
        application.replaceContainer(container)

        runBlocking {
            // Clear first: the catalogue persists to disk, so without this a test meant to see a
            // first run would quietly read the previous test's cache and never reach the state it
            // is about.
            container.catalog.clear()
            // The catalogue is fetched, never bundled — so a journey has to fetch it too, from the
            // fake. Without this every night plans correctly and then has nothing to say.
            container.catalog.refresh("en-US")
            container.history.clear()
            container.synthesizer.clearCache()
            container.settings.update {
                settings(
                    it.copy(
                        useDeviceLocation = false,
                        manualLatitude = SF_LATITUDE,
                        manualLongitude = SF_LONGITUDE,
                        clockOffsetHours = 0,
                        musicUri = "spotify:playlist:fixture",
                        musicTitle = "Fixture Bed",
                        musicArtworkUrl = "",
                    )
                )
            }
        }
    }

    /**
     * Signed in, but the narration catalogue could not be fetched — a first run with no network.
     *
     * The app ships no bundled scripts, so this is a real state a user can meet, and the only one
     * where the app genuinely has nothing to say.
     */
    fun startWithNoNarration(settings: (UserSettings) -> UserSettings = { it }) {
        speech.failListScripts = true
        start(settings)
    }

    /**
     * Signed in, the catalogue fetched cleanly, and the server had nothing to send.
     *
     * The other empty state, and the one the app used to get wrong: with three-quarters of the
     * catalog unscripted this is a normal answer about the corpus rather than a failure, so the
     * screen has to keep showing tonight's sky and say the words are what is missing.
     */
    fun startWithAnEmptyCorpus(settings: (UserSettings) -> UserSettings = { it }) {
        speech.emptyListScripts = true
        start(settings)
    }

    /** Same as [start], but nobody is signed in — for exercising the gate itself. */
    fun startSignedOut(settings: (UserSettings) -> UserSettings = { it }) {
        signedOut = true
        start(settings)
    }

    /** Tonight's plan, computed the way the app computes it. */
    fun planTonight(): NightPlan = runBlocking { container.sessionController.previewTonight().second }

    /** Moves the clock so [millisBefore] remain until the given moment. */
    fun standJustBefore(momentUtcMillis: Long, millisBefore: Long) {
        clock.set(momentUtcMillis - millisBefore)
    }

    fun stop() {
        container.sessionController.stop()
        runBlocking { container.synthesizer.clearCache() }
    }

    private companion object {
        // San Francisco. Any fixed site works; this one matches the engine's own test fixtures.
        const val SF_LATITUDE = 37.7749
        const val SF_LONGITUDE = -122.4194

        /**
         * 8pm local on the current date — before dusk in summer, after it in winter, and in both
         * cases inside the 24-hour planning horizon so a plan always exists.
         */
        fun anHourBeforeDuskTonight(): Long =
            Calendar.getInstance(TimeZone.getDefault()).apply {
                set(Calendar.HOUR_OF_DAY, 20)
                set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }.timeInMillis
    }
}
