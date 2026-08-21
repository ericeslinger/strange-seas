package com.pfooti.nightsky.journey

import android.content.Context
import com.pfooti.nightsky.account.Account
import com.pfooti.nightsky.account.Accounts
import com.pfooti.nightsky.account.SignInResult
import com.pfooti.nightsky.music.MusicController
import com.pfooti.nightsky.narration.ScriptMeta
import com.pfooti.nightsky.sky.SkyCatalog
import com.pfooti.nightsky.sky.ViewingMode
import com.pfooti.nightsky.tts.ClusterInfo
import com.pfooti.nightsky.tts.Registers
import com.pfooti.nightsky.tts.ScriptText
import com.pfooti.nightsky.tts.SpeechApi
import com.pfooti.nightsky.tts.Spoken
import com.pfooti.nightsky.tts.VoiceSelection
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger

/**
 * Stand-ins for the three things the app does not own: a paid speech API, another company's music
 * app, and the passage of time.
 *
 * Everything else runs for real. These fakes record what they were asked to do, because most of
 * what is worth asserting in a journey is an *interaction* — that the bed was paused before the
 * narration started, that a stale cue was never spoken — rather than a pixel.
 */

/**
 * Speech that costs nothing and always sounds the same.
 *
 * Returns a real MP3 lifted from the app's own assets, so `NarrationSynthesizer` caches it,
 * `NarrationPlayer` decodes it and ExoPlayer actually plays it. A fake that returned empty bytes
 * would let a broken playback path pass, which is precisely the kind of failure these tests exist
 * to catch.
 */
class FakeSpeechApi(private val audio: ByteArray) : SpeechApi {

    /** Script ids asked for, with the settings asked for. */
    val requests = CopyOnWriteArrayList<Pair<String, VoiceSelection>>()
    private val calls = AtomicInteger(0)

    /** Set to imitate a slow API — the prefetch behaviour only matters when synthesis is not free. */
    @Volatile var latencyMillis: Long = 0

    /** Set to make the next synthesis fail, for testing the "carry on with the night" path. */
    @Volatile var failNext: Boolean = false

    /** Set to imitate a first run with no network, where the catalogue cannot be fetched. */
    @Volatile var failListScripts: Boolean = false

    /**
     * Set to imitate a *successful* fetch that returns nothing — a server with no corpus for this
     * language. Deliberately distinct from [failListScripts]: those two produced identical screens
     * until the walkthrough of 2026-08-20 found that a working download was being reported as a
     * missing one, and keeping them apart here is what stops that regressing.
     */
    @Volatile var emptyListScripts: Boolean = false

    val callCount: Int get() = calls.get()

    override suspend fun synthesize(scriptId: String, voice: VoiceSelection): Spoken {
        requests += scriptId to voice
        calls.incrementAndGet()
        if (latencyMillis > 0) delay(latencyMillis)
        if (failNext) {
            failNext = false
            error("fake synthesis failure")
        }
        // A resolved signature, never the register name — same shape as the real server.
        return Spoken(audio, "item=$scriptId|provider=fake|voice=fixture-${voice.cluster.hashCode()}")
    }

    /**
     * Claims a sleep script for every object in the catalogue.
     *
     * Derived from `SkyCatalog` rather than hardcoded, so it cannot drift as objects are added and
     * a journey never fails because the night happened to plan an object the fake forgot. The real
     * corpus is smaller; what matters here is that *something* is narratable whatever the sky does.
     */
    override suspend fun listScripts(languageCode: String): List<ScriptMeta> {
        if (failListScripts) error("no network")
        if (emptyListScripts) return emptyList()
        return SkyCatalog.ALL.map { obj ->
            ScriptMeta(
                id = "${obj.id}__sleep__any__01",
                objectId = obj.id,
                mode = ViewingMode.SLEEP,
                kind = null,
                variant = "01",
                tags = listOf("dreamy"),
                revision = 1,
            )
        }
    }

    /**
     * The four registers with fixed render keys, so the synthesizer's cache behaves exactly as it
     * does against the real server — keyed off a resolved digest, never the register name.
     */
    override suspend fun listClusters(languageCode: String): List<ClusterInfo> = listOf(
        ClusterInfo(Registers.FIELDNOTE, "Fieldnote", "Warm and precise.", "fx-fieldnote-1"),
        ClusterInfo(Registers.DEEP_FIELD, "Deep Field", "Awed and patient.", "fx-deep-field-1"),
        ClusterInfo(Registers.FAR_COUNTRY, "Far Country", "Slower and stranger.", "fx-far-country-1"),
        ClusterInfo(Registers.CLOSE, "Close", "A near-whisper.", "fx-close-1"),
    )

    /** Fixture words for the N12 on-device-voice path (temporary, like the feature). */
    override suspend fun fetchScriptText(scriptId: String): ScriptText =
        ScriptText(text = "A fixture script for $scriptId, read by the device.", revision = 1)
}

/**
 * Spotify, without Spotify.
 *
 * Records the call order rather than just counts: "paused then resumed" and "resumed then paused"
 * are very different bugs, and only one of them is audible.
 */
class FakeMusicController : MusicController {

    val calls = CopyOnWriteArrayList<String>()

    override val kind: String = "fake"
    @Volatile var available: Boolean = true
    @Volatile var connects: Boolean = true

    override fun isAvailable(): Boolean = available

    override suspend fun connect(): Result<Unit> {
        calls += "connect"
        return if (connects) Result.success(Unit) else Result.failure(IllegalStateException("fake"))
    }

    override suspend fun playLoop(uri: String): Result<Unit> {
        calls += "playLoop:$uri"
        return Result.success(Unit)
    }

    override suspend fun pause() {
        calls += "pause"
    }

    override suspend fun resume() {
        calls += "resume"
    }

    override fun disconnect() {
        calls += "disconnect"
    }

    fun callsMatching(prefix: String): List<String> = calls.filter { it.startsWith(prefix) }
}

/**
 * A clock the test drives.
 *
 * A night is hours long, so journey tests cannot wait for one. This does not speed time up — the
 * session's `delay`s are real — it lets the test *place* the session inside the night, so a cue is
 * seconds away rather than hours.
 *
 * Deliberately not the device clock, which must never be shifted: Google rejects the TTS
 * service-account JWT when the device clock is off, and the resulting error names nothing useful.
 */
class FakeClock(startMillis: Long) {

    /**
     * An offset from real time, not a frozen instant.
     *
     * This matters more than it looks. `SessionController.waitUntil` loops on
     * `remaining = cueTime - now()`, so a clock that does not tick makes the remaining time never
     * shrink and the session waits forever. The session's delays are real; what this shifts is
     * *where in the night* the session believes it is.
     */
    @Volatile private var offsetMillis: Long = startMillis - System.currentTimeMillis()

    fun now(): Long = System.currentTimeMillis() + offsetMillis

    /** Jump forward in the session's timeline without waiting. */
    fun advance(millis: Long) { offsetMillis += millis }

    /** Place the session at [millis] as of this instant. */
    fun set(millis: Long) { offsetMillis = millis - System.currentTimeMillis() }
}

/**
 * Two seconds of real narration, shipped in the *test* APK.
 *
 * The app itself bundles no audio — narration is synthesised at runtime — so the fixture lives
 * here. It is the same clip the Cloud Function returns under the emulator, so a journey test and a
 * backend test are listening to the same thing.
 *
 * Note this reads the **instrumentation** context's assets, not the app's: the file is in the test
 * APK, and `targetContext.assets` would not find it.
 */
fun fixtureAudio(instrumentationContext: Context): ByteArray =
    instrumentationContext.assets.open("fixture-narration.mp3").use { it.readBytes() }

/**
 * An account that is simply already signed in.
 *
 * Journey tests must not depend on a Google account existing on the device, nor on a network. The
 * sign-in *flow* is worth a test of its own one day; every other journey starts on the far side of
 * it, which is where a user spends all their time.
 */
class FakeAccounts(
    signedInAs: Account? = Account("test-uid", "tester@example.com", "Tester"),
) : Accounts {

    private val _current = MutableStateFlow(signedInAs)
    override val current: StateFlow<Account?> = _current.asStateFlow()

    val signInCalls = AtomicInteger(0)

    override suspend fun signIn(activity: android.app.Activity): SignInResult {
        signInCalls.incrementAndGet()
        val account = Account("test-uid", "tester@example.com", "Tester")
        _current.value = account
        return SignInResult.Success(account)
    }

    override suspend fun signOut() { _current.value = null }
}
