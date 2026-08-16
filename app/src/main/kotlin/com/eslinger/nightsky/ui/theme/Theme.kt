package com.eslinger.nightsky.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// The app is used in a dark bedroom with the phone face up on a nightstand. There is no light
// theme, on purpose: every surface stays near black, and the accents are dim and blue-grey so a
// glance at the screen doesn't cost the user their dark adaptation.
private val NightBackground = Color(0xFF05070F)
private val NightSurface = Color(0xFF0B1020)
private val NightSurfaceVariant = Color(0xFF141B31)
private val Starlight = Color(0xFFE8ECF8)
private val DimStarlight = Color(0xFF9AA6C4)
private val Accent = Color(0xFF8FA6D8)
private val WarnRed = Color(0xFFB86B6B)

private val NightColors = darkColorScheme(
    primary = Accent,
    onPrimary = NightBackground,
    secondary = DimStarlight,
    onSecondary = NightBackground,
    background = NightBackground,
    onBackground = Starlight,
    surface = NightSurface,
    onSurface = Starlight,
    surfaceVariant = NightSurfaceVariant,
    onSurfaceVariant = DimStarlight,
    error = WarnRed,
    outline = Color(0xFF2A3350),
)

@Composable
fun NarratedNightSkyTheme(
    // Accepted for API symmetry and previews; the app is dark either way.
    @Suppress("UNUSED_PARAMETER") darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = NightColors,
        content = content,
    )
}
