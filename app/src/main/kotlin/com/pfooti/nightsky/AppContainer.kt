package com.pfooti.nightsky

import android.content.Context
import com.pfooti.nightsky.account.Accounts
import com.pfooti.nightsky.account.FirebaseAccounts
import com.pfooti.nightsky.audio.DuckingAudioFocus
import com.pfooti.nightsky.data.NarrationHistoryStore
import com.pfooti.nightsky.data.SettingsRepository
import com.pfooti.nightsky.location.LocationProvider
import com.pfooti.nightsky.music.MusicAuthorizer
import com.pfooti.nightsky.music.MusicController
import com.pfooti.nightsky.music.MusicControllers
import com.pfooti.nightsky.narration.NarrationPlayer
import com.pfooti.nightsky.narration.ScriptCatalog
import com.pfooti.nightsky.tts.CallableSpeechApi
import com.pfooti.nightsky.tts.LocalNarrationSynthesizer
import com.pfooti.nightsky.tts.SpeechApi
import com.pfooti.nightsky.tts.NarrationSynthesizer
import com.pfooti.nightsky.session.SessionController
import com.pfooti.nightsky.sky.SkyEngine
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/**
 * Hand-rolled dependency graph. The object count here is small enough that a DI framework would
 * cost more than it saves; if this grows past a screen, reach for Hilt.
 */
class AppContainer(
    private val context: Context,
    private val fakes: Fakes = Fakes(),
) {

    /**
     * The collaborators an instrumented test replaces.
     *
     * Exactly three, and each is here because it is the boundary of something the app does not own:
     * a paid speech API, another company's music app, and the passage of time. Everything else —
     * planning, script selection, ducking, caching, the whole session state machine — is the code
     * under test and is never substituted.
     *
     * Location is deliberately absent: a test turns `useDeviceLocation` off and writes coordinates
     * into settings, which is a supported user configuration rather than a test-only seam.
     */
    class Fakes(
        val speech: SpeechApi? = null,
        val musicFactory: ((Context) -> MusicController)? = null,
        /** Wall-clock source for the session. The testing offset still applies on top. */
        val realNow: (() -> Long)? = null,
        /**
         * Whether music control is possible at all, which in production means "is Spotify
         * installed". A function rather than a nullable String because null is a meaningful
         * answer — it means *available* — so it cannot double as "not overridden".
         */
        val musicUnavailableReason: (() -> String?)? = null,
        /** Sign-in. Journey tests supply an already-signed-in fake rather than a Google account. */
        val accounts: Accounts? = null,
    )

    private val applicationScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    val accounts: Accounts by lazy { fakes.accounts ?: FirebaseAccounts(context) }

    val settings by lazy { SettingsRepository(context) }
    val history by lazy { NarrationHistoryStore(context) }
    val catalog by lazy { ScriptCatalog(context, ttsClient) }

    /**
     * Speech comes from the Cloud Function proxy. Nothing here holds a Google credential any more —
     * the caller's identity is the signed-in user's token and nothing else.
     */
    val ttsClient: SpeechApi by lazy { fakes.speech ?: CallableSpeechApi() }
    val synthesizer by lazy { NarrationSynthesizer(context, ttsClient) }
    val engine by lazy { SkyEngine() }
    val locationProvider by lazy { LocationProvider(context) }

    /** Public so the settings screen can audition a voice without starting a session. */
    val player by lazy { NarrationPlayer(context) }
    private val focus by lazy { DuckingAudioFocus(context) }

    /**
     * A fresh music controller. Not a singleton: the settings screen uses a throwaway one to prove
     * authorisation works, and it must not hold or close the connection a running night is using.
     *
     * [from] must be an Activity if the connection might have to authorise — see
     * [MusicControllers.create]. It defaults to the application context, which is what a session
     * needs: it runs with the screen off and no Activity to hold on to.
     */
    fun createMusicController(from: Context = context.applicationContext): MusicController =
        fakes.musicFactory?.invoke(from) ?: MusicControllers.create(from)

    /** The consent flow, or null when there is nothing to authorise against. */
    fun createAuthorizer(from: Context): MusicAuthorizer? = MusicControllers.createAuthorizer(from)

    /** Why music control is impossible right now, in words, or null when it should work. */
    fun musicUnavailableReason(): String? {
        // Presence, not value: the override's whole point is being able to answer *null* — meaning
        // "music works" — and an elvis here would treat that as "no override" and fall through.
        val override = fakes.musicUnavailableReason
        return if (override != null) override() else MusicControllers.unavailableReason(context)
    }

    val sessionController: SessionController by lazy {
        SessionController(
            engine = engine,
            settings = settings,
            history = history,
            catalog = catalog,
            synthesizer = synthesizer,
            player = player,
            focus = focus,
            locationProvider = locationProvider,
            // No Activity here on purpose: a night runs with the screen off. Authorisation is a
            // one-off done from Settings, and Spotify remembers it from then on.
            musicFactory = { createMusicController() },
            scope = applicationScope,
            realNow = fakes.realNow ?: System::currentTimeMillis,
            localVoice = localVoice,
        )
    }

    /**
     * The N12 on-device-voice test rig (temporary): the words from the proxy, the render from the
     * phone's own TextToSpeech. Built over [ttsClient] so journey fakes supply the text too.
     */
    private val localVoice: SessionController.LocalVoice by lazy {
        val local = LocalNarrationSynthesizer(context)
        object : SessionController.LocalVoice {
            override suspend fun fetchText(scriptId: String): String =
                ttsClient.fetchScriptText(scriptId).text

            override suspend fun render(scriptId: String, text: String) =
                local.render(scriptId, text)
        }
    }
}
