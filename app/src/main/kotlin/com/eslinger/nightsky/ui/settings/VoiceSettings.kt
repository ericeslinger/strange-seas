package com.eslinger.nightsky.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.eslinger.nightsky.tts.TtsVoice

/**
 * A label plus a dropdown. Material3's ExposedDropdownMenuBox would be the idiomatic control, but
 * these lists run to dozens of voices and a plain anchored menu keeps the layout predictable in a
 * scrolling settings column.
 */
@Composable
fun <T> PickerRow(
    label: String,
    selectedLabel: String,
    options: List<T>,
    optionLabel: (T) -> String,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    var expanded by remember { mutableStateOf(false) }
    Column(modifier) {
        Text(label, style = MaterialTheme.typography.bodyLarge)
        Box {
            OutlinedButton(
                onClick = { expanded = true },
                enabled = enabled && options.isNotEmpty(),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(selectedLabel, maxLines = 1)
            }
            DropdownMenu(
                expanded = expanded,
                onDismissRequest = { expanded = false },
                modifier = Modifier.heightIn(max = 360.dp),
            ) {
                options.forEach { option ->
                    DropdownMenuItem(
                        text = { Text(optionLabel(option)) },
                        onClick = {
                            expanded = false
                            onSelect(option)
                        },
                    )
                }
            }
        }
    }
}

/**
 * Groups voices by model family, Chirp 3 first.
 *
 * The picker shows the family because that is the choice that actually changes the character of the
 * reading; within a family the individual names are interchangeable enough to just list.
 */
fun List<TtsVoice>.forLanguage(languageCode: String): List<TtsVoice> =
    filter { languageCode in it.languageCodes }
        .sortedWith(compareByDescending<TtsVoice> { it.isChirp3 }.thenBy { it.family }.thenBy { it.shortName })

/** Every English locale the API offers, so the accent list is never out of date. */
fun List<TtsVoice>.englishLocales(): List<String> =
    flatMap { it.languageCodes }
        .filter { it.startsWith("en-", ignoreCase = true) }
        .distinct()
        .sorted()

/** "en-GB" reads better as "English (United Kingdom)" in a picker. */
fun localeLabel(code: String): String {
    val region = code.substringAfter('-', "")
    val name = REGION_NAMES[region.uppercase()] ?: region.uppercase()
    return if (name.isEmpty()) code else "English — $name"
}

private val REGION_NAMES = mapOf(
    "US" to "United States",
    "GB" to "United Kingdom",
    "AU" to "Australia",
    "IN" to "India",
    "CA" to "Canada",
    "IE" to "Ireland",
    "NZ" to "New Zealand",
    "ZA" to "South Africa",
    "SG" to "Singapore",
    "PH" to "Philippines",
    "NG" to "Nigeria",
    "KE" to "Kenya",
    "HK" to "Hong Kong",
)

/** How a voice reads in the dropdown: family first, since that is the meaningful difference. */
fun voiceLabel(voice: TtsVoice): String =
    "${voice.family} · ${voice.shortName}" + when (voice.gender) {
        "MALE" -> " (m)"
        "FEMALE" -> " (f)"
        else -> ""
    }

@Composable
fun VoiceStatusLine(text: String, isError: Boolean = false) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
        horizontalArrangement = Arrangement.Start,
    ) {
        Text(
            text,
            style = MaterialTheme.typography.bodySmall,
            color = if (isError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
