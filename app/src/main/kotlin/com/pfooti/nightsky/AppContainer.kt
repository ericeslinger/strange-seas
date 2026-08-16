package com.pfooti.nightsky

import android.content.Context
import com.pfooti.nightsky.audio.DuckingAudioFocus
import com.pfooti.nightsky.data.NarrationHistoryStore
import com.pfooti.nightsky.data.SettingsRepository
import com.pfooti.nightsky.location.LocationProvider
import com.pfooti.nightsky.music.MusicAuthorizer
import com.pfooti.nightsky.music.MusicController
import com.pfooti.nightsky.music.MusicControllers
import com.pfooti.nightsky.narration.NarrationPlayer
import com.pfooti.nightsky.narration.NarrationScriptLibrary
import com.pfooti.nightsky.tts.GoogleTtsClient
import com.pfooti.nightsky.tts.NarrationSynthesizer
import com.pfooti.nightsky.tts.TtsAuthFactory
import com.pfooti.nightsky.session.SessionController
import com.pfooti.nightsky.sky.SkyEngine
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/**
 * Hand-rolled dependency graph. The object count here is small enough that a DI framework would
 * cost more than it saves; if this grows past a screen, reach for Hilt.
 */
class AppContainer(private val context: Context) {

    private val applicationScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    val settings by lazy { SettingsRepository(context) }
    val history by lazy { NarrationHistoryStore(context) }
    val library by lazy { NarrationScriptLibrary(context.assets) }

    /** Null when no Google Cloud credentials are configured; the UI says so rather than going quiet. */
    val ttsAuth by lazy { TtsAuthFactory.create(context) }
    val ttsClient by lazy { ttsAuth?.let { GoogleTtsClient(it) } }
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
        MusicControllers.create(from)

    /** The consent flow, or null when there is nothing to authorise against. */
    fun createAuthorizer(from: Context): MusicAuthorizer? = MusicControllers.createAuthorizer(from)

    /** Why music control is impossible right now, in words, or null when it should work. */
    fun musicUnavailableReason(): String? = MusicControllers.unavailableReason(context)

    val sessionController: SessionController by lazy {
        SessionController(
            engine = engine,
            settings = settings,
            history = history,
            library = library,
            synthesizer = synthesizer,
            player = player,
            focus = focus,
            locationProvider = locationProvider,
            // No Activity here on purpose: a night runs with the screen off. Authorisation is a
            // one-off done from Settings, and Spotify remembers it from then on.
            musicFactory = { createMusicController() },
            scope = applicationScope,
        )
    }
}
