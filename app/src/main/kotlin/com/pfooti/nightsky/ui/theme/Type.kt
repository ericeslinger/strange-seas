package com.pfooti.nightsky.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import com.pfooti.nightsky.R

/**
 * The brand pair (research/brand.md): Spectral for display, object names and body; IBM Plex Mono
 * for metadata, timestamps and eyebrow labels, letter-spaced. Both bundled under the SIL OFL —
 * the license texts ship in assets/licenses and the About screen credits them.
 */
val Spectral = FontFamily(
    Font(R.font.spectral_regular, FontWeight.Normal),
    Font(R.font.spectral_italic, FontWeight.Normal, FontStyle.Italic),
    Font(R.font.spectral_medium, FontWeight.Medium),
    Font(R.font.spectral_semibold, FontWeight.SemiBold),
)

val PlexMono = FontFamily(
    Font(R.font.ibm_plex_mono_regular, FontWeight.Normal),
    Font(R.font.ibm_plex_mono_medium, FontWeight.Medium),
)

/**
 * Material's scale with the families swapped: everything readable is Spectral, every label role
 * is Plex Mono. Buttons therefore come out mono — deliberate, that is the design's eyebrow
 * treatment, not an accident of the mapping.
 */
val NightTypography: Typography = Typography().let { base ->
    Typography(
        displayLarge = base.displayLarge.copy(fontFamily = Spectral),
        displayMedium = base.displayMedium.copy(fontFamily = Spectral),
        displaySmall = base.displaySmall.copy(fontFamily = Spectral),
        headlineLarge = base.headlineLarge.copy(fontFamily = Spectral),
        headlineMedium = base.headlineMedium.copy(fontFamily = Spectral),
        headlineSmall = base.headlineSmall.copy(fontFamily = Spectral),
        titleLarge = base.titleLarge.copy(fontFamily = Spectral),
        titleMedium = base.titleMedium.copy(fontFamily = Spectral, fontWeight = FontWeight.Medium),
        titleSmall = base.titleSmall.copy(fontFamily = Spectral, fontWeight = FontWeight.Medium),
        bodyLarge = base.bodyLarge.copy(fontFamily = Spectral),
        bodyMedium = base.bodyMedium.copy(fontFamily = Spectral),
        bodySmall = base.bodySmall.copy(fontFamily = Spectral),
        labelLarge = base.labelLarge.copy(fontFamily = PlexMono, letterSpacing = 0.04.em),
        labelMedium = base.labelMedium.copy(fontFamily = PlexMono, letterSpacing = 0.06.em),
        labelSmall = base.labelSmall.copy(fontFamily = PlexMono, letterSpacing = 0.08.em),
    )
}
