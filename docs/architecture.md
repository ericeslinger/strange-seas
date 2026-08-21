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
   `searchAltitude` finds dusk; dawn closes the window, or `planHorizonMillis` (24 hours from now)
   if dawn is somehow further off than that. The horizon is a search bound, not a session length —
   planning reaches forward to the whole coming night, so opening the app at noon shows tonight
   rather than nothing. `maxEvents` is what bounds how much actually gets said.
2. Walk every catalog object across that window on a four-minute grid, recording altitude/azimuth.
3. Each object's best sample becomes one candidate cue — an interior peak is a **culmination**, a
   peak pinned to the end means it's still **rising**, pinned to the start means **descending**.
4. Apply the altitude floor always, and the visibility filters only in stargazing mode (below).
5. Score by appeal and altitude, demote anything narrated on recent nights, then greedily pick a
   well-spaced subset.

Sampling instead of searching sidesteps every awkward case at once — circumpolar objects, objects
that never rise, objects that transit in daylight — and four-minute resolution is far finer than
narration timing needs. It is also trivially testable: `SkyEngineTest` checks the results against
the closed-form culmination altitude, `90° − |latitude − declination|`.

### Modes change what qualifies

`ViewingMode` is threaded through planning rather than bolted onto the UI, because the two modes
want genuinely different skies. (Since N6, 2026-08-21, `:app` always passes `SLEEP` — the
Eyes-open posture left the app with stargazing tabled — but the engine keeps both modes: what
follows is what `STARGAZING` *means* if a live-directions design ever revives it.)

| | `SLEEP` (default) | `STARGAZING` |
| :--- | :--- | :--- |
| Magnitude limit | ignored | enforced |
| Bright-Moon washout | ignored | enforced |
| Altitude floor | enforced (default 10°) | enforced (default 25°) |
| Score weighting | 0.85 appeal / 0.15 altitude | 0.6 appeal / 0.4 altitude |
| Scripts | `mode: sleep` | `mode: stargazing` |

The reasoning is that visibility filters exist to stop the app pointing at something the listener
can't see. With their eyes closed that concern evaporates — a tenth-magnitude galaxy under a full
Moon is exactly as imaginable as Vega — so sleep mode drops them and leans on how evocative an
object is instead. What it does *not* drop is the altitude floor: the cue still has to be true, or
the narration is lying to someone who is falling asleep trusting it.

### Two subtleties worth keeping in mind

- **Refraction.** Object altitudes use `Refraction.Normal` (apparent position, which is what you
  see). Twilight uses `Refraction.None`, because twilight thresholds are defined geometrically and
  the library clamps its refraction correction near the horizon — mixing the two put dusk about half
  a degree, and a couple of minutes, off.
- **Star slots are global.** Astronomy Engine models fixed objects by binding RA/Dec to one of eight
  process-wide `Body.Star1..Star8` slots. `SkyEngine` serialises every use behind a lock and only
  ever touches `Star1`. Calling `defineStar` anywhere else will corrupt an in-flight plan.

## Where the voice comes from

Narration is synthesised on the device at run time by Google Cloud TTS (Chirp 3), not shipped as
audio. That is a deliberate prototype choice: voice, accent and reading speed are the parameters
being tuned, and baking audio into the APK would make every experiment a rebuild-and-re-render
cycle.

- Scripts are bundled **verbatim** from `content/scripts/` — an asset source directory points
  straight at the authoring folder, so there is no generated copy to drift. `NarrationScriptLibrary`
  strips the front matter at load time and uses it for mode/kind/variant selection.
- `NarrationSynthesizer` caches every render on disk under a SHA-256 of *the text and the voice
  settings together*. A script in a given voice is paid for exactly once; changing any voice knob
  transparently produces a fresh render, which is what makes A/B-ing two voices work.
- Cues are known minutes in advance, so the controller renders cue *n+1* while cue *n* is still
  waiting. By the time a cue fires its audio is almost always already on disk.
- Credentials come from either a service-account JSON asset (the documented OAuth path, complete
  with on-device JWT signing) or an API key from `local.properties`. See `docs/gcp-tts.md`.

Cloud TTS does offer a bidirectional streaming endpoint, but it exists for conversational latency.
Prefetching whole files is simpler, survives a flaky connection better, and streaming requests can't
return MP3 anyway.

## How a narration actually happens

The app never streams music. It asks Spotify to play a playlist and then talks over it:

1. `SessionController` waits until the cue time, having already prefetched the audio.
2. `DuckingAudioFocus` requests `AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK`. The system tells Spotify to
   lower its volume — not pause. This is the mechanism the whole product rests on.
3. `NarrationPlayer` plays the file through ExoPlayer, with ExoPlayer's own focus handling turned
   **off** so the bed doesn't bounce back up in the gaps.
4. Focus is abandoned in a `finally`, including on cancellation, so a stopped session never leaves
   the music ducked.

Synthesis deliberately happens *before* focus is taken: ducking the music for the seconds a network
call takes would put a hole in the bed with nothing in it.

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
- **Nothing is spoken without credentials.** Cloud TTS is required; the settings screen says so
  plainly rather than going quiet.
- **Sleep-mode coverage is partial.** Twelve objects have sleep scripts, covering most cues on a
  mid-August SF night. Uncovered cues appear in the timeline marked "no narration yet" and pass in
  silence.
- **Spotify is untested end to end.** The controller is written but cannot compile until the SDK
  `.aar` is present, so it has never run.
- **Deep-sky visibility is crude.** In stargazing mode, a single magnitude limit plus a bright-Moon
  rule. Real light pollution and surface brightness are ignored. (Sleep mode sidesteps this
  entirely.)
- **A voice change invalidates the whole cache.** Correct, but it means the first night after
  switching voices re-synthesises everything.
