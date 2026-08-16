# Architecture

Three Gradle modules, arranged so the interesting part is testable without an emulator.

```
:astronomy   vendored Astronomy Engine (MIT, upstream, untouched)
:sky         pure Kotlin/JVM — catalog + night planner + preview CLI     ← unit tested
:app         Android — audio, ducking, Spotify, Compose UI, foreground service
```

`:sky` has no Android dependency on purpose. Everything that decides *what to narrate and when* runs
on the JVM, so `./gradlew :sky:test` verifies the hard part in seconds, and `:sky:previewNights`
prints a fortnight of schedules without touching a device.

## How a night gets planned

`SkyEngine.planNight()` does not search for rise/set/transit events. It samples.

1. Find the dark window: the Sun's geometric altitude decides whether it's already dark, otherwise
   `searchAltitude` finds dusk; dawn or the session length closes the window.
2. Walk every catalog object across that window on a four-minute grid, recording altitude/azimuth.
3. Each object's best sample becomes one candidate cue — an interior peak is a **culmination**, a
   peak pinned to the end means it's still **rising**, pinned to the start means **descending**.
4. Filter on magnitude, on the altitude floor, and on whether a bright Moon has washed the object
   out.
5. Score by appeal and altitude, demote anything narrated on recent nights, then greedily pick a
   well-spaced subset.

Sampling instead of searching sidesteps every awkward case at once — circumpolar objects, objects
that never rise, objects that transit in daylight — and four-minute resolution is far finer than
narration timing needs. It is also trivially testable: `SkyEngineTest` checks the results against
the closed-form culmination altitude, `90° − |latitude − declination|`.

### Two subtleties worth keeping in mind

- **Refraction.** Object altitudes use `Refraction.Normal` (apparent position, which is what you
  see). Twilight uses `Refraction.None`, because twilight thresholds are defined geometrically and
  the library clamps its refraction correction near the horizon — mixing the two put dusk about half
  a degree, and a couple of minutes, off.
- **Star slots are global.** Astronomy Engine models fixed objects by binding RA/Dec to one of eight
  process-wide `Body.Star1..Star8` slots. `SkyEngine` serialises every use behind a lock and only
  ever touches `Star1`. Calling `defineStar` anywhere else will corrupt an in-flight plan.

## How a narration actually happens

The app never streams music. It asks Spotify to play a playlist and then talks over it:

1. `SessionController` waits until the cue time.
2. `DuckingAudioFocus` requests `AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK`. The system tells Spotify to
   lower its volume — not pause. This is the mechanism the whole product rests on.
3. `NarrationPlayer` plays the clip through ExoPlayer, with ExoPlayer's own focus handling turned
   **off** so the bed doesn't bounce back up in the gaps.
4. Focus is abandoned in a `finally`, including on cancellation, so a stopped session never leaves
   the music ducked.

Because ducking is a system-level mechanism, all of this works with no Spotify at all — the app just
talks over whatever is already playing. That is the default state until the App Remote `.aar` is
added (see `app/libs/README.md`).

`SleepSessionService` is a foreground service that owns none of this logic. It exists to keep the
process alive with the screen off, hold a partial wake lock so cues don't drift in doze, and offer a
stop button. The controller itself lives at application scope in `AppContainer`.

## Known gaps

- **Scheduling in deep doze.** Cues use a chunked `delay()` under a wake lock. That is adequate for
  a phone charging on a nightstand and may drift on a battery-saving device. If it does, the fix is
  `AlarmManager.setExactAndAllowWhileIdle` per cue.
- **No narration audio yet.** Six scripts exist in `content/scripts/`; nothing has been rendered, so
  the app currently plans a full night and narrates none of it. The UI marks these "no narration
  yet".
- **Spotify is untested end to end.** The controller is written but cannot compile until the SDK
  `.aar` is present, so it has never run.
- **Deep-sky visibility is crude.** A single magnitude limit plus a bright-Moon rule. Real light
  pollution and surface brightness are ignored.
