package com.pfooti.nightsky.data

/**
 * What the music bed should do while a narration is speaking over it.
 *
 * The two options exist because the obvious middle ground — "duck it further" — is not reachable.
 * `AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK` says *duck*, never *duck this much*: the depth is chosen by
 * whichever app is playing, and Spotify picks its own. Attenuating the media stream from here does
 * not help either, because narration rides the same stream, and on Bluetooth with absolute volume
 * the change is forwarded to the headphones and quietens everything at the far end.
 *
 * So only the app that owns the music can make the music quieter, and the only depth control
 * Spotify's App Remote exposes is a full stop.
 */
enum class MusicUnderNarration {

    /** Let the system duck the bed, whatever depth it chooses. Narration sits inside the music. */
    DUCK,

    /**
     * Stop the bed for the length of the cue and start it again afterwards. Maximum contrast, at
     * the cost of Spotify's pause/resume latency being audible at both ends.
     */
    PAUSE,
}
