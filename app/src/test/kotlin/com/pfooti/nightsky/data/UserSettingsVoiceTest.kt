package com.pfooti.nightsky.data

import com.pfooti.nightsky.tts.Registers
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The register default: nights read in Far Country unless an explicit pick in Advanced says
 * otherwise. The register id is the whole voice request — resolution to an actual voice happens
 * server-side. (The posture-to-register mapping this file used to pin left with the Eyes-open
 * posture, N6.)
 */
class UserSettingsVoiceTest {

    @Test
    fun `a null cluster resolves to the default register`() {
        assertEquals(Registers.FAR_COUNTRY, UserSettings().voiceSelection.cluster)
    }

    @Test
    fun `an explicit cluster overrides the default`() {
        val settings = UserSettings(voiceCluster = Registers.CLOSE)
        assertEquals(Registers.CLOSE, settings.voiceSelection.cluster)
    }
}
