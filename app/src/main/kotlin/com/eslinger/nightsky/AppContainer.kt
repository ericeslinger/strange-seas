package com.eslinger.nightsky

import android.content.Context
import com.eslinger.nightsky.audio.DuckingAudioFocus
import com.eslinger.nightsky.data.NarrationHistoryStore
import com.eslinger.nightsky.data.SettingsRepository
import com.eslinger.nightsky.location.LocationProvider
import com.eslinger.nightsky.music.MusicControllers
import com.eslinger.nightsky.narration.NarrationPlayer
import com.eslinger.nightsky.narration.NarrationScriptLibrary
import com.eslinger.nightsky.tts.GoogleTtsClient
import com.eslinger.nightsky.tts.NarrationSynthesizer
import com.eslinger.nightsky.tts.TtsAuthFactory
import com.eslinger.nightsky.session.SessionController
import com.eslinger.nightsky.sky.SkyEngine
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
            musicFactory = { MusicControllers.create(context) },
            scope = applicationScope,
        )
    }
}
