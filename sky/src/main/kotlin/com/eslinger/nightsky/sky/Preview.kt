package com.eslinger.nightsky.sky

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** How many recent narrations to remember for the repeat-suppression pass. */
private const val RECENT_HISTORY = 24

/**
 * Developer tool: print the narration schedule for the next N nights at a location, so content
 * work can proceed without an emulator or a clear sky.
 *
 * ```
 * ./gradlew :sky:previewNights -Plat=37.7749 -Plon=-122.4194 -Pnights=14 -Pzone=America/Los_Angeles
 * ```
 */
fun main(args: Array<String>) {
    val opts = args.mapNotNull { arg ->
        arg.removePrefix("--").split('=', limit = 2).takeIf { it.size == 2 }?.let { it[0] to it[1] }
    }.toMap()

    val site = SiteLocation(
        latitudeDegrees = opts["lat"]?.toDouble() ?: 37.7749,
        longitudeDegrees = opts["lon"]?.toDouble() ?: -122.4194,
    )
    val zone = ZoneId.of(opts["zone"] ?: "America/Los_Angeles")
    val nights = opts["nights"]?.toInt() ?: 14
    val startMillis = opts["start"]?.let { Instant.parse(it).toEpochMilli() } ?: System.currentTimeMillis()
    val mode = opts["mode"]?.let { token ->
        ViewingMode.entries.firstOrNull { it.name.equals(token, ignoreCase = true) }
            ?: error("Unknown mode '$token'; expected sleep or stargazing")
    } ?: ViewingMode.SLEEP
    val config = NightPlanConfig(
        mode = mode,
        minAltitudeDegrees = opts["minAlt"]?.toDouble() ?: 10.0,
        magnitudeLimit = opts["magLimit"]?.toDouble() ?: 8.5,
        maxEvents = opts["maxEvents"]?.toInt() ?: 14,
        sessionDurationMillis = (opts["hours"]?.toDouble() ?: 4.0).let { (it * 3_600_000).toLong() },
    )

    val engine = SkyEngine()
    val clock = DateTimeFormatter.ofPattern("HH:mm", Locale.US).withZone(zone)
    val date = DateTimeFormatter.ofPattern("EEE MMM d", Locale.US).withZone(zone)

    println("Narration schedule — ${site.latitudeDegrees}, ${site.longitudeDegrees} (${zone.id})")
    println(
        "Mode ${mode.name.lowercase(Locale.US)}, session ${config.sessionDurationMillis / 3_600_000.0}h, " +
            "floor ${config.minAltitudeDegrees}°" +
            if (mode == ViewingMode.STARGAZING) ", mag limit ${config.magnitudeLimit}" else " (visibility filters off)"
    )

    // Anchor each night at local 21:00 so a run at any hour produces the same nightly list.
    var evening = Instant.ofEpochMilli(startMillis).atZone(zone).toLocalDate().atTime(21, 0)
    // Carry history forward exactly as the app does, so the preview shows real night-to-night
    // variety rather than the same ten objects fourteen times.
    val recent = ArrayDeque<String>()
    repeat(nights) {
        val plan = engine.planNight(
            site,
            evening.atZone(zone).toInstant().toEpochMilli(),
            config.copy(recentlyNarratedIds = recent.toList()),
        )
        for (event in plan.events.asReversed()) recent.addFirst(event.objectId)
        while (recent.size > RECENT_HISTORY) recent.removeLast()
        println()
        print("${date.format(evening.atZone(zone))}  ")
        if (!plan.hasDarkness) {
            println("no astronomical darkness")
        } else {
            println(
                "dark ${clock.format(Instant.ofEpochMilli(plan.windowStartUtcMillis))}" +
                    "–${clock.format(Instant.ofEpochMilli(plan.windowEndUtcMillis))}   " +
                    "moon ${(plan.moonIlluminatedFraction * 100).toInt()}%" +
                    (if (plan.moonAboveHorizon) " (up)" else " (down)")
            )
            for (e in plan.events) {
                println(
                    "  %s  %-26s %-11s %-27s alt %4.1f°  mag %5.1f  score %.2f".format(
                        Locale.US,
                        clock.format(Instant.ofEpochMilli(e.timeUtcMillis)),
                        e.displayName,
                        e.kind.name.lowercase(Locale.US),
                        e.positionPhrase,
                        e.altitudeDegrees,
                        e.magnitude,
                        e.score,
                    )
                )
            }
        }
        evening = evening.plusDays(1)
    }
}
