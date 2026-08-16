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
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(container: AppContainer, onBack: () -> Unit) {
    val viewModel: SettingsViewModel = viewModel(factory = SettingsViewModel.factory(container))
    val settings by viewModel.settings.collectAsStateWithLifecycle()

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
                label = "Faintest object to mention",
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
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(label, style = MaterialTheme.typography.bodyLarge)
            Text(
                display(value),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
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
