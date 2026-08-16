package com.eslinger.nightsky.sky

/**
 * What the listener is actually doing, which changes both what is worth narrating and how it
 * should be said.
 *
 * These are genuinely different products sharing an engine, so the mode is threaded through
 * planning rather than bolted on at the UI.
 */
enum class ViewingMode {

    /**
     * Eyes closed, drifting off. Nothing has to be *visible* — the Moon can be blazing, the object
     * can be tenth magnitude and hopeless from a city, and it makes no difference to someone
     * imagining it. What matters is that it is genuinely up there right now, and that it is worth
     * imagining. Scripts written for this mode invite the mind outward rather than pointing.
     */
    SLEEP,

    /**
     * Outside, actually looking. Now visibility is the whole game: magnitude limits, moonlight
     * washing out faint extended objects, and a high-enough altitude to clear rooftops all matter,
     * and the narration tells you where to point your eyes.
     */
    STARGAZING,
}
