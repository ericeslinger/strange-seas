package com.pfooti.nightsky.data

import com.pfooti.nightsky.sky.ViewingMode
import com.pfooti.nightsky.tts.Registers
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The posture-to-register mapping from the settled design: eyes closed reads in Far Country,
 * eyes open in Fieldnote, and an explicit pick in Advanced overrides either. The register id is
 * the whole voice request — resolution to an actual voice happens server-side.
 */
class UserSettingsVoiceTest {

    @Test
    fun `a null cluster follows the posture`() {
        assertEquals(
            Registers.FAR_COUNTRY,
            UserSettings(viewingMode = ViewingMode.SLEEP).voiceSelection.cluster,
        )
        assertEquals(
            Registers.FIELDNOTE,
            UserSettings(viewingMode = ViewingMode.STARGAZING).voiceSelection.cluster,
        )
    }

    @Test
    fun `an explicit cluster overrides the posture`() {
        val settings = UserSettings(viewingMode = ViewingMode.SLEEP, voiceCluster = Registers.CLOSE)
        assertEquals(Registers.CLOSE, settings.voiceSelection.cluster)
    }

    @Test
    fun `switching posture moves the default register with it`() {
        val closed = UserSettings(viewingMode = ViewingMode.SLEEP)
        val open = closed.copy(viewingMode = ViewingMode.STARGAZING)
        assertEquals(Registers.FAR_COUNTRY, closed.postureCluster)
        assertEquals(Registers.FIELDNOTE, open.postureCluster)
    }
}
