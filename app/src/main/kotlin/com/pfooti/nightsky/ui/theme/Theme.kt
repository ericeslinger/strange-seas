package com.pfooti.nightsky.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

/**
 * The night palette (research/brand.md), by name. The M3 color scheme below maps most of it;
 * these exist for the places the role set can't reach — ink-3 timestamps, signal structure, the
 * ember now-bar — so a screen never re-invents a hex.
 *
 * The load-bearing rule travels with the palette: every state must be legible from luminance,
 * weight or position; color may reinforce a state and may never be the only thing carrying it.
 * Desaturate a screen to check.
 */
object NightPalette {
    /** The ground — night screens. */
    val Void = Color(0xFF0A0709)
    /** Cards, sheets, the timeline. */
    val Surface = Color(0xFF161012)
    /** The active row, pressed states. */
    val Raised = Color(0xFF221A1C)
    /** Rules and borders. */
    val Line = Color(0xFF3A2A2E)
    /** Primary text — warm bone, never pure white. */
    val Ink = Color(0xFFF0E7DE)
    /** Now: the live cue, the one thing happening; the mark's fill. */
    val Ember = Color(0xFFF5A87E)
    /** Secondary text, upcoming cues. */
    val Ink2 = Color(0xFF9C867F)
    /** Structure: horizon, dividers. Large shapes only — never text. */
    val Signal = Color(0xFFB23A2C)
    /** Timestamps, disabled. Never body text — fails contrast on purpose. */
    val Ink3 = Color(0xFF514240)
}

// The app is used in a dark bedroom with the phone face up on a nightstand. There is no light
// theme, on purpose. Error maps to ember rather than signal: signal fails text contrast by
// design ("large shapes only"), and an error is a thing happening — the ember slot.
private val NightColors = darkColorScheme(
    primary = NightPalette.Ember,
    onPrimary = NightPalette.Void,
    secondary = NightPalette.Ink2,
    onSecondary = NightPalette.Void,
    secondaryContainer = NightPalette.Raised,
    onSecondaryContainer = NightPalette.Ink,
    tertiary = NightPalette.Ink2,
    onTertiary = NightPalette.Void,
    background = NightPalette.Void,
    onBackground = NightPalette.Ink,
    surface = NightPalette.Surface,
    onSurface = NightPalette.Ink,
    surfaceVariant = NightPalette.Raised,
    onSurfaceVariant = NightPalette.Ink2,
    surfaceContainerLowest = NightPalette.Void,
    surfaceContainerLow = NightPalette.Surface,
    surfaceContainer = NightPalette.Surface,
    surfaceContainerHigh = NightPalette.Raised,
    surfaceContainerHighest = NightPalette.Raised,
    // Elevation overlays would wash the palette toward the tint color; the palette already
    // grades depth by hand (void → surface → raised), so the tint stays on the surface itself.
    surfaceTint = NightPalette.Surface,
    error = NightPalette.Ember,
    onError = NightPalette.Void,
    errorContainer = NightPalette.Raised,
    onErrorContainer = NightPalette.Ember,
    outline = NightPalette.Line,
    outlineVariant = NightPalette.Line,
    inverseSurface = NightPalette.Ink,
    inverseOnSurface = NightPalette.Void,
    inversePrimary = NightPalette.Signal,
)

@Composable
fun StrangeSeasTheme(
    // Accepted for API symmetry and previews; the app is dark either way.
    @Suppress("UNUSED_PARAMETER") darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = NightColors,
        typography = NightTypography,
        content = content,
    )
}
