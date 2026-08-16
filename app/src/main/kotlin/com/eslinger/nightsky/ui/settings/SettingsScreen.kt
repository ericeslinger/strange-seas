package com.eslinger.nightsky.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.eslinger.nightsky.AppContainer
import com.eslinger.nightsky.sky.ViewingMode
import com.eslinger.nightsky.tts.TtsVoiceConfig
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(container: AppContainer, onBack: () -> Unit) {
    val viewModel: SettingsViewModel = viewModel(factory = SettingsViewModel.factory(container))
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val voiceCatalog by viewModel.voiceCatalog.collectAsStateWithLifecycle()
    val voicePreview by viewModel.preview.collectAsStateWithLifecycle()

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
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 20.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text("Mode", style = MaterialTheme.typography.titleMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(
                    selected = settings.viewingMode == ViewingMode.SLEEP,
                    onClick = { viewModel.update { it.copy(viewingMode = ViewingMode.SLEEP) } },
                    label = { Text("Falling asleep") },
                )
                FilterChip(
                    selected = settings.viewingMode == ViewingMode.STARGAZING,
                    onClick = { viewModel.update { it.copy(viewingMode = ViewingMode.STARGAZING) } },
                    label = { Text("Looking up") },
                )
            }
            Text(
                when (settings.viewingMode) {
                    ViewingMode.SLEEP ->
                        "Nothing has to be visible — the Moon, city light and faintness stop " +
                            "mattering, and the narration invites you outward rather than pointing."
                    ViewingMode.STARGAZING ->
                        "Only what you could actually see: magnitude and moonlight are enforced, " +
                            "and the narration tells you where to look."
                },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            HorizontalDivider()

            Text("Voice", style = MaterialTheme.typography.titleMedium)
            VoiceSection(
                settings = settings,
                catalog = voiceCatalog,
                preview = voicePreview,
                credentialLabel = viewModel.credentialLabel,
                onUpdate = viewModel::update,
                onPreview = viewModel::previewVoice,
                onRetry = viewModel::refreshVoices,
            )

            HorizontalDivider()

            SettingRow("Use my device's location") {
                Switch(
                    checked = settings.useDeviceLocation,
                    onCheckedChange = { on -> viewModel.update { it.copy(useDeviceLocation = on) } },
                )
            }

            if (!settings.useDeviceLocation) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    OutlinedTextField(
                        value = settings.manualLatitude.toString(),
                        onValueChange = { text ->
                            text.toDoubleOrNull()
                                ?.takeIf { it in -90.0..90.0 }
                                ?.let { lat -> viewModel.update { it.copy(manualLatitude = lat) } }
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
                                ?.let { lon -> viewModel.update { it.copy(manualLongitude = lon) } }
                        },
                        label = { Text("Longitude") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                }
            }

            HorizontalDivider()

            OutlinedTextField(
                value = settings.musicUri,
                onValueChange = { uri -> viewModel.update { it.copy(musicUri = uri) } },
                label = { Text("Spotify playlist URI") },
                placeholder = { Text("spotify:playlist:…") },
                supportingText = { Text("Leave blank to narrate over whatever is already playing.") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )

            HorizontalDivider()

            SliderSetting(
                label = "Session length",
                value = settings.sessionHours,
                valueRange = 0.5f..8f,
                steps = 14,
                display = { "${it.roundToTenth()} hours" },
                onChange = { hours -> viewModel.update { it.copy(sessionHours = hours) } },
            )

            SliderSetting(
                label = "Ignore anything below",
                value = settings.minAltitudeDegrees,
                valueRange = 5f..60f,
                steps = 10,
                display = { "${it.roundToInt()}° above the horizon" },
                onChange = { alt -> viewModel.update { it.copy(minAltitudeDegrees = alt) } },
            )

            SliderSetting(
                label = if (settings.viewingMode == ViewingMode.SLEEP) {
                    "Faintest object to mention (ignored while asleep)"
                } else {
                    "Faintest object to mention"
                },
                value = settings.magnitudeLimit,
                valueRange = 3f..9f,
                steps = 11,
                display = { "magnitude ${it.roundToTenth()}" },
                onChange = { mag -> viewModel.update { it.copy(magnitudeLimit = mag) } },
            )

            SliderSetting(
                label = "Narrations per night",
                value = settings.maxNarrationsPerNight.toFloat(),
                valueRange = 3f..20f,
                steps = 16,
                display = { "${it.roundToInt()}" },
                onChange = { count -> viewModel.update { it.copy(maxNarrationsPerNight = count.roundToInt()) } },
            )

            SliderSetting(
                label = "Minimum gap between narrations",
                value = settings.minGapMinutes.toFloat(),
                valueRange = 4f..40f,
                steps = 17,
                display = { "${it.roundToInt()} minutes" },
                onChange = { gap -> viewModel.update { it.copy(minGapMinutes = gap.roundToInt()) } },
            )

            SliderSetting(
                label = "Narration volume",
                value = settings.narrationVolume,
                valueRange = 0.2f..1f,
                steps = 7,
                display = { "${(it * 100).roundToInt()}%" },
                onChange = { volume -> viewModel.update { it.copy(narrationVolume = volume) } },
            )

            HorizontalDivider()

            OutlinedButton(onClick = viewModel::clearHistory, modifier = Modifier.fillMaxWidth()) {
                Text("Forget what I've already heard")
            }
            OutlinedButton(onClick = viewModel::clearAudioCache, modifier = Modifier.fillMaxWidth()) {
                Text("Clear cached narration audio")
            }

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
                onChange = { hours -> viewModel.update { it.copy(clockOffsetHours = hours.roundToInt()) } },
            )
            Text(
                "Shifts the app's idea of the current time so a whole session can be run in " +
                    "daylight. Cue times shown elsewhere are in shifted time; the delays between " +
                    "them are real.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(
                "The app avoids repeating objects it narrated on recent nights. Clearing this " +
                    "makes everything eligible again.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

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
 * Voice, accent and pace, populated from the live `voices.list` response.
 *
 * The list is fetched rather than hardcoded because Google keeps adding Chirp voices, and because
 * the whole reason narration is synthesised at runtime is to make these knobs turnable.
 */
@Composable
private fun VoiceSection(
    settings: com.eslinger.nightsky.data.UserSettings,
    catalog: VoiceCatalogState,
    preview: VoicePreviewState,
    credentialLabel: String?,
    onUpdate: ((com.eslinger.nightsky.data.UserSettings) -> com.eslinger.nightsky.data.UserSettings) -> Unit,
    onPreview: () -> Unit,
    onRetry: () -> Unit,
) {
    when (catalog) {
        is VoiceCatalogState.NotConfigured -> {
            VoiceStatusLine(
                "No Google Cloud credentials configured, so nothing can be spoken. " +
                    "See docs/gcp-tts.md.",
                isError = true,
            )
            return
        }

        is VoiceCatalogState.Loading -> {
            VoiceStatusLine("Fetching the voice list…")
            return
        }

        is VoiceCatalogState.Failed -> {
            VoiceStatusLine(catalog.message, isError = true)
            OutlinedButton(onClick = onRetry) { Text("Try again") }
            return
        }

        is VoiceCatalogState.Ready -> Unit
    }

    val voices = (catalog as VoiceCatalogState.Ready).voices
    val locales = voices.englishLocales()
    val forLocale = voices.forLanguage(settings.ttsLanguageCode)

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        PickerRow(
            label = "Accent",
            selectedLabel = localeLabel(settings.ttsLanguageCode),
            options = locales,
            optionLabel = ::localeLabel,
            onSelect = { locale ->
                // The current voice belongs to the old locale, so move to that locale's best
                // equivalent rather than leaving a name the API will reject.
                val replacement = voices.forLanguage(locale).firstOrNull()
                onUpdate { current ->
                    current.copy(
                        ttsLanguageCode = locale,
                        ttsVoiceName = replacement?.name ?: current.ttsVoiceName,
                    )
                }
            },
        )

        PickerRow(
            label = "Voice",
            selectedLabel = forLocale.firstOrNull { it.name == settings.ttsVoiceName }
                ?.let(::voiceLabel)
                ?: settings.ttsVoiceName,
            options = forLocale,
            optionLabel = ::voiceLabel,
            onSelect = { voice -> onUpdate { it.copy(ttsVoiceName = voice.name) } },
        )

        SliderSetting(
            label = "Reading speed",
            value = settings.ttsSpeakingRate,
            valueRange = TtsVoiceConfig.MIN_SPEAKING_RATE..TtsVoiceConfig.MAX_SPEAKING_RATE,
            steps = 34,
            display = { "${it.roundToTenth()}×" },
            onChange = { rate -> onUpdate { it.copy(ttsSpeakingRate = rate) } },
        )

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
