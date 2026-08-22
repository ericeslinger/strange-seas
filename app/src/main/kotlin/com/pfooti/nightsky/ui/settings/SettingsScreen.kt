package com.pfooti.nightsky.ui.settings

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Scaffold
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.pfooti.nightsky.AppContainer
import com.pfooti.nightsky.data.MusicUnderNarration
import com.pfooti.nightsky.data.UserSettings
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(container: AppContainer, onBack: () -> Unit, onAbout: () -> Unit) {
    val viewModel: SettingsViewModel = viewModel(factory = SettingsViewModel.factory(container))
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val registers by viewModel.registers.collectAsStateWithLifecycle()
    val musicLinkState by viewModel.musicLink.collectAsStateWithLifecycle()
    val account by container.accounts.current.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val voicePreview by viewModel.preview.collectAsStateWithLifecycle()
    val spotifyAuth by viewModel.spotifyAuth.collectAsStateWithLifecycle()
    var selectedTab by rememberSaveable { mutableIntStateOf(0) }
    // App Remote puts its consent dialog on screen itself, which needs an Activity rather
    // than the application context. LocalContext is a ContextWrapper chain in Compose, so
    // walk it rather than assuming.
    val activity = LocalContext.current.findActivity()
    // Launching Spotify's consent screen from *our* Activity is what makes it legal: Spotify
    // starting it from its own process is a background activity launch and gets BAL_BLOCKed.
    val authLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        activity?.let { viewModel.onSpotifyAuthResult(it, result.resultCode, result.data) }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Settings") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background,
                ),
            )
        },
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            // Tabs rather than sub-screens: each panel is a short scroll, and settings you are
            // comparing (a voice against its volume, a playlist against how it ducks) stay one tap
            // apart instead of one navigation stack apart.
            PrimaryTabRow(
                selectedTabIndex = selectedTab,
                containerColor = MaterialTheme.colorScheme.background,
            ) {
                SettingsTab.entries.forEachIndexed { index, tab ->
                    Tab(
                        selected = selectedTab == index,
                        onClick = { selectedTab = index },
                        text = { Text(tab.label) },
                    )
                }
            }

            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 20.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Spacer(Modifier.height(4.dp))
                when (SettingsTab.entries[selectedTab]) {
                    SettingsTab.NARRATION -> NarrationPanel(
                        settings = settings,
                        registers = registers,
                        voicePreview = voicePreview,
                        credentialLabel = viewModel.credentialLabel,
                        onUpdate = viewModel::update,
                        onPreview = viewModel::previewVoice,
                        onRetryRegisters = viewModel::refreshRegisters,
                        onClearAudioCache = viewModel::clearAudioCache,
                    )
                    SettingsTab.ADVANCED -> AdvancedPanel(
                        settings = settings,
                        onUpdate = viewModel::update,
                        onClearHistory = viewModel::clearHistory,
                    )
                    SettingsTab.MUSIC -> MusicPanel(
                        settings = settings,
                        linkState = musicLinkState,
                        authState = spotifyAuth,
                        unavailableReason = viewModel.musicUnavailableReason,
                        onCheck = viewModel::checkMusicLink,
                        onClear = viewModel::clearMusicLink,
                        loadArtwork = viewModel::artwork,
                        onAuthorize = {
                            val current = activity
                            val intent = current?.let(viewModel::spotifyLoginIntent)
                            if (intent != null) {
                                viewModel.onSpotifyAuthStarted()
                                authLauncher.launch(intent)
                            }
                        },
                        onUpdate = viewModel::update,
                    )
                }
                Spacer(Modifier.height(24.dp))

                // Account sits below the panels rather than inside one: it belongs to none of
                // narration, advanced or music, and burying it in a tab would hide it.
                HorizontalDivider()
                SettingRow(account?.label ?: "Not signed in") {
                    OutlinedButton(onClick = { scope.launch { container.accounts.signOut() } }) {
                        Text("Sign out")
                    }
                }
                TextButton(onClick = onAbout) { Text("About Strange Seas") }
                Spacer(Modifier.height(24.dp))
            }
        }
    }
}

/** The three things a person actually comes to Settings to change. */
private enum class SettingsTab(val label: String) {
    NARRATION("Narration"),
    ADVANCED("Advanced"),
    MUSIC("Music"),
}

@Composable
private fun NarrationPanel(
    settings: UserSettings,
    registers: RegisterListState,
    voicePreview: VoicePreviewState,
    credentialLabel: String?,
    onUpdate: ((UserSettings) -> UserSettings) -> Unit,
    onPreview: () -> Unit,
    onRetryRegisters: () -> Unit,
    onClearAudioCache: () -> Unit,
) {
    RegisterSection(
        settings = settings,
        state = registers,
        preview = voicePreview,
        credentialLabel = credentialLabel,
        onUpdate = onUpdate,
        onPreview = onPreview,
        onRetry = onRetryRegisters,
    )

    HorizontalDivider()

    SliderSetting(
        label = "Narration volume",
        value = settings.narrationVolume,
        valueRange = 0.2f..1f,
        steps = 7,
        display = { "${(it * 100).roundToInt()}%" },
        onChange = { volume -> onUpdate { it.copy(narrationVolume = volume) } },
    )

    OutlinedButton(onClick = onClearAudioCache, modifier = Modifier.fillMaxWidth()) {
        Text("Clear cached narration audio")
    }
    Text(
        "Audio is synthesised on demand and cached under a hash of the words and the register's " +
            "resolved voice, so a re-tuned register re-renders rather than reusing the old take.",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

/**
 * Where you go to disagree with the defaults. Everything here has a sensible value already,
 * and nothing here is required to have a good night.
 */
@Composable
private fun AdvancedPanel(
    settings: UserSettings,
    onUpdate: ((UserSettings) -> UserSettings) -> Unit,
    onClearHistory: () -> Unit,
) {
    SettingRow("Use my device's location") {
        Switch(
            checked = settings.useDeviceLocation,
            onCheckedChange = { on -> onUpdate { it.copy(useDeviceLocation = on) } },
        )
    }

    if (!settings.useDeviceLocation) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedTextField(
                value = settings.manualLatitude.toString(),
                onValueChange = { text ->
                    text.toDoubleOrNull()
                        ?.takeIf { it in -90.0..90.0 }
                        ?.let { lat -> onUpdate { it.copy(manualLatitude = lat) } }
                },
                label = { Text("Latitude") },
                singleLine = true,
                modifier = Modifier.weight(1f),
            )
            OutlinedTextField(
                value = settings.manualLongitude.toString(),
                onValueChange = { text ->
                    text.toDoubleOrNull()
                        ?.takeIf { it in -180.0..180.0 }
                        ?.let { lon -> onUpdate { it.copy(manualLongitude = lon) } }
                },
                label = { Text("Longitude") },
                singleLine = true,
                modifier = Modifier.weight(1f),
            )
        }
    }

    HorizontalDivider()

    // No "session length" here any more: the night runs from dusk to dawn and "Narrations per
    // night" is what bounds it. See NightPlanConfig.planHorizonMillis.
    SliderSetting(
        label = "Ignore anything below",
        value = settings.minAltitudeDegrees,
        valueRange = 5f..60f,
        steps = 10,
        display = { "${it.roundToInt()}° above the horizon" },
        onChange = { alt -> onUpdate { it.copy(minAltitudeDegrees = alt) } },
    )

    SliderSetting(
        // Sleep never enforces visibility, so this is honest about being inert; it stays
        // reachable because the engine still knows how to use it (see SkyEngine).
        label = "Faintest object to mention (ignored while asleep)",
        value = settings.magnitudeLimit,
        valueRange = 3f..9f,
        steps = 11,
        display = { "magnitude ${it.roundToTenth()}" },
        onChange = { mag -> onUpdate { it.copy(magnitudeLimit = mag) } },
    )

    // These two describe the untoured night — a flat list, evenly spread. A tour night is
    // bounded by dawn and shaped by the three settings below instead, so they are shown together
    // and the inactive pair says which it is rather than vanishing: a control that disappears is
    // a control nobody can find their way back to.
    SliderSetting(
        label = if (settings.tours) "Narrations per night (list nights only)" else "Narrations per night",
        value = settings.maxNarrationsPerNight.toFloat(),
        valueRange = 3f..20f,
        steps = 16,
        display = { "${it.roundToInt()}" },
        onChange = { count -> onUpdate { it.copy(maxNarrationsPerNight = count.roundToInt()) } },
    )

    SliderSetting(
        label = if (settings.tours) "Minimum gap (list nights only)" else "Minimum gap between narrations",
        value = settings.minGapMinutes.toFloat(),
        valueRange = 4f..40f,
        steps = 17,
        display = { "${it.roundToInt()} minutes" },
        onChange = { gap -> onUpdate { it.copy(minGapMinutes = gap.roundToInt()) } },
    )

    HorizontalDivider()

    SettingRow("Visit one patch of sky at a time") {
        Switch(
            checked = settings.tours,
            onCheckedChange = { on -> onUpdate { it.copy(tours = on) } },
        )
    }
    Text(
        "Instead of spreading the night evenly, point somewhere, then say three or four things " +
            "about that part of the sky before moving on.",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )

    if (settings.tours) {
        SliderSetting(
            label = "Things said about each part of the sky",
            value = settings.objectsPerTour.toFloat(),
            valueRange = 2f..6f,
            steps = 3,
            display = { "${it.roundToInt()}" },
            onChange = { n -> onUpdate { it.copy(objectsPerTour = n.roundToInt()) } },
        )

        // Two numbers, never one. A single spacing control cannot say "close together, then far
        // apart", which is the whole idea — see docs/tour-grammar.md §4.
        SliderSetting(
            label = "Quiet between them",
            value = settings.withinTourGapMinutes.toFloat(),
            valueRange = 1f..8f,
            steps = 6,
            display = { "${it.roundToInt()} minutes" },
            onChange = { gap -> onUpdate { it.copy(withinTourGapMinutes = gap.roundToInt()) } },
        )

        SliderSetting(
            label = "Quiet before moving on",
            value = settings.betweenTourGapMinutes.toFloat(),
            valueRange = 3f..20f,
            steps = 16,
            display = { "${it.roundToInt()} minutes" },
            onChange = { gap -> onUpdate { it.copy(betweenTourGapMinutes = gap.roundToInt()) } },
        )
    }

    HorizontalDivider()

    OutlinedButton(onClick = onClearHistory, modifier = Modifier.fillMaxWidth()) {
        Text("Forget what I've already heard")
    }
    Text(
        "The app avoids repeating objects it narrated on recent nights. Clearing this makes " +
            "everything eligible again.",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )

    HorizontalDivider()

    Text("Testing", style = MaterialTheme.typography.titleMedium)
    SliderSetting(
        label = "Pretend it is later",
        value = settings.clockOffsetHours.toFloat(),
        valueRange = -12f..12f,
        steps = 23,
        display = { hours ->
            when (val rounded = hours.roundToInt()) {
                0 -> "off — using the real clock"
                else -> "%+d hours".format(rounded)
            }
        },
        onChange = { hours -> onUpdate { it.copy(clockOffsetHours = hours.roundToInt()) } },
    )
    Text(
        "Shifts the app's idea of the current time so a whole session can be run in daylight. " +
            "Cue times shown elsewhere are in shifted time; the delays between them are real.",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )

}

/**
 * The music bed. Everything here is optional — with no link set the app simply narrates over
 * whatever is already playing, and ducking works regardless of who owns the audio.
 */
@Composable
private fun MusicPanel(
    settings: UserSettings,
    linkState: MusicLinkState,
    authState: SpotifyAuthState,
    unavailableReason: String?,
    onCheck: (String) -> Unit,
    onClear: () -> Unit,
    loadArtwork: suspend (String) -> ByteArray?,
    onAuthorize: () -> Unit,
    onUpdate: ((UserSettings) -> UserSettings) -> Unit,
) {
    if (unavailableReason != null) {
        Text(
            unavailableReason,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.error,
        )
        Text(
            "Narration still works — it will simply play over whatever is already on.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        return
    }

    MusicLinkSection(
        settings = settings,
        state = linkState,
        onCheck = onCheck,
        onClear = onClear,
        loadArtwork = loadArtwork,
    )

    HorizontalDivider()

    Text("While a narration plays", style = MaterialTheme.typography.titleMedium)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(
            selected = settings.musicUnderNarration == MusicUnderNarration.DUCK,
            onClick = { onUpdate { it.copy(musicUnderNarration = MusicUnderNarration.DUCK) } },
            label = { Text("Duck the music") },
        )
        FilterChip(
            selected = settings.musicUnderNarration == MusicUnderNarration.PAUSE,
            onClick = { onUpdate { it.copy(musicUnderNarration = MusicUnderNarration.PAUSE) } },
            label = { Text("Pause it") },
        )
    }
    Text(
        when (settings.musicUnderNarration) {
            MusicUnderNarration.DUCK ->
                "The music dips and keeps playing underneath. How far it dips is Spotify's " +
                    "choice, not this app's — there is no way to ask for a deeper dip."
            MusicUnderNarration.PAUSE ->
                "The music stops for the cue and starts again after. Much more contrast, " +
                    "but Spotify takes a moment to stop and to pick back up."
        },
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )

    HorizontalDivider()

    Text("Connection", style = MaterialTheme.typography.titleMedium)
    Row(
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        OutlinedButton(
            onClick = onAuthorize,
            enabled = authState !is SpotifyAuthState.Connecting,
        ) { Text("Authorize Spotify") }
        if (authState is SpotifyAuthState.Connecting) {
            CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
        }
    }
    Text(
        when (authState) {
            is SpotifyAuthState.Idle ->
                "Spotify asks for permission the first time this app talks to it. Doing that " +
                    "here means it does not happen at dusk, in the dark, mid-session."
            is SpotifyAuthState.Connecting -> "Waiting for Spotify…"
            is SpotifyAuthState.Connected -> "Connected. Spotify will take the playlist from here."
            is SpotifyAuthState.Failed -> authState.message
        },
        style = MaterialTheme.typography.bodySmall,
        color = if (authState is SpotifyAuthState.Failed) {
            MaterialTheme.colorScheme.error
        } else {
            MaterialTheme.colorScheme.onSurfaceVariant
        },
    )
}

/**
 * The music bed's link: paste, confirm, and then see what you actually chose.
 *
 * Two states rather than a bare text field. Sharing from Spotify yields an `https://open.spotify…`
 * link while the SDK only plays `spotify:` URIs, so the field has to accept both — and once it
 * has, an opaque identifier is no confirmation that the right playlist was pasted. The check
 * resolves the link to its name and cover.
 */
@Composable
private fun MusicLinkSection(
    settings: UserSettings,
    state: MusicLinkState,
    onCheck: (String) -> Unit,
    onClear: () -> Unit,
    loadArtwork: suspend (String) -> ByteArray?,
) {
    if (settings.musicUri.isBlank()) {
        var draft by rememberSaveable { mutableStateOf("") }
        OutlinedTextField(
            value = draft,
            onValueChange = { draft = it },
            label = { Text("Spotify playlist link") },
            placeholder = { Text("https://open.spotify.com/playlist/… or spotify:playlist:…") },
            supportingText = { Text("Leave blank to narrate over whatever is already playing.") },
            singleLine = true,
            isError = state is MusicLinkState.Failed,
            modifier = Modifier.fillMaxWidth(),
        )
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Button(
                onClick = { onCheck(draft) },
                enabled = draft.isNotBlank() && state !is MusicLinkState.Checking,
            ) { Text("Check") }
            if (state is MusicLinkState.Checking) {
                CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
            }
        }
        if (state is MusicLinkState.Failed) {
            Text(
                state.message,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
            )
        }
        return
    }

    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
        Row(
            modifier = Modifier.padding(12.dp).fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            PlaylistArtwork(url = settings.musicArtworkUrl, load = loadArtwork)
            Column(Modifier.weight(1f)) {
                Text(
                    "Spotify",
                    style = MaterialTheme.typography.labelSmall,
                    color = SPOTIFY_GREEN,
                )
                Text(
                    settings.musicTitle.ifBlank { settings.musicUri.substringAfterLast(':') },
                    style = MaterialTheme.typography.bodyLarge,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    if (settings.musicTitle.isBlank()) {
                        "Name unconfirmed — it will still play."
                    } else {
                        settings.musicUri.split(':').getOrElse(1) { "link" }
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            TextButton(onClick = onClear) { Text("Clear") }
        }
    }
    if (state is MusicLinkState.Failed) {
        Text(
            state.message,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/**
 * Cover art, fetched on demand. Deliberately not an image-loading library: this is one small
 * bitmap on one screen, and Coil would be a dependency for a single call site.
 */
@Composable
private fun PlaylistArtwork(url: String, load: suspend (String) -> ByteArray?) {
    var bitmap by remember(url) { mutableStateOf<ImageBitmap?>(null) }
    LaunchedEffect(url) {
        if (url.isBlank()) return@LaunchedEffect
        bitmap = load(url)
            ?.let { bytes -> BitmapFactory.decodeByteArray(bytes, 0, bytes.size) }
            ?.asImageBitmap()
    }
    val shape = RoundedCornerShape(6.dp)
    val current = bitmap
    if (current != null) {
        Image(
            bitmap = current,
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.size(56.dp).clip(shape),
        )
    } else {
        // A placeholder of the same size, so the row does not jump when the art arrives.
        Box(Modifier.size(56.dp).clip(shape).background(MaterialTheme.colorScheme.surface))
    }
}

/** Spotify's brand green, for the provider label only. */
private val SPOTIFY_GREEN = Color(0xFF1DB954)

@Composable
private fun SettingRow(label: String, control: @Composable () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodyLarge)
        control()
    }
}

@Composable
private fun SliderSetting(
    label: String,
    value: Float,
    valueRange: ClosedFloatingPointRange<Float>,
    steps: Int,
    display: (Float) -> String,
    onChange: (Float) -> Unit,
) {
    Column {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // The label takes the slack and the value keeps its space: without the weight, a long
            // label squeezes the value column until "7.0" wraps to one character per line.
            Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
            Text(
                display(value),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
            )
        }
        Slider(
            value = value.coerceIn(valueRange),
            onValueChange = onChange,
            valueRange = valueRange,
            steps = steps,
        )
    }
}

private fun Float.roundToTenth(): String = "%.1f".format(this)

/**
 * The register — how the night is read, not who reads it.
 *
 * Nothing here names a provider voice: the server owns the mapping, so a register can be
 * re-voiced in the console without this screen becoming a lie. Labels and descriptions come
 * from the same place, with a fixed offline fallback so the picker never disappears.
 */
@Composable
private fun RegisterSection(
    settings: UserSettings,
    state: RegisterListState,
    preview: VoicePreviewState,
    credentialLabel: String?,
    onUpdate: ((UserSettings) -> UserSettings) -> Unit,
    onPreview: () -> Unit,
    onRetry: () -> Unit,
) {
    Text("Register", style = MaterialTheme.typography.titleMedium)

    val clusters = when (state) {
        is RegisterListState.Ready -> state.clusters
        else -> FALLBACK_REGISTERS
    }

    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        RegisterList(
            clusters = clusters,
            selectedCluster = settings.voiceCluster,
            defaultCluster = settings.defaultCluster,
            onSelect = { cluster -> onUpdate { it.copy(voiceCluster = cluster) } },
        )

        when (state) {
            is RegisterListState.Loading -> VoiceStatusLine("Fetching the registers…")
            is RegisterListState.Failed -> {
                VoiceStatusLine(state.message, isError = true)
                OutlinedButton(onClick = onRetry) { Text("Try again") }
            }
            is RegisterListState.Ready -> Unit
        }

        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedButton(
                onClick = onPreview,
                enabled = preview !is VoicePreviewState.Working,
            ) {
                Text(if (preview is VoicePreviewState.Working) "Synthesising…" else "Hear it")
            }
        }

        (preview as? VoicePreviewState.Failed)?.let { VoiceStatusLine(it.message, isError = true) }
        credentialLabel?.let { VoiceStatusLine("Authenticating with $it") }
    }
}

/** Compose hands out a ContextWrapper, not the Activity itself; unwrap until one turns up. */
private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}
