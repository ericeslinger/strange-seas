# Strange Seas

*A sea of stars.* (Formerly "Narrated Night Sky" — the GCP project id `narrated-night-sky` and the
application id `com.pfooti.nightsky` deliberately keep the old name; see `research/brand.md`. The
GitHub repo was `narrated_night_sky` until 2026-12-13 and is now `strange-seas`.)

An Android sleep app that works out what's actually overhead from where you are, plays an ambient
music bed through Spotify, and ducks in a short planetarium-style narration when something worth
mentioning reaches its best moment for the night.

It has two modes. **Falling asleep** is the default: your eyes are closed, so nothing has to be
*visible* — the narration invites you outward, and moonlight and city glare stop mattering.
**Looking up** is for when you're actually outside, and tightens the sky to what you could really
see.

The concept and its reasoning are in [`initial_design.md`](initial_design.md). The build is
described in [`docs/architecture.md`](docs/architecture.md).

## Status

Scaffolded and building. Nothing has been run against a real sky yet.

| Piece | State |
| :--- | :--- |
| Sky engine (`:sky`) | Working, unit tested, verified against closed-form culmination altitudes |
| Catalog | 55 objects — planets, Moon, 20 bright stars, 28 deep-sky |
| Android app (`:app`) | Compiles, produces a debug APK; not yet run on a device |
| Ducking / audio focus | Written, not yet exercised on hardware |
| Narration voice | Google Cloud Chirp 3, synthesised on device and cached — **needs credentials**, see `docs/gcp-tts.md` |
| Spotify App Remote | Written, **cannot compile until the SDK `.aar` is added** — see `app/libs/README.md` |
| Narration scripts | 24 (`content/scripts/`): 12 sleep, 12 stargazing |

## Getting started

Open the project in Android Studio and let it sync — it supplies its own JDK and Android SDK. From
the command line you need `ANDROID_HOME` pointing at an SDK with platform 37, then:

```sh
./gradlew :sky:test          # the part worth testing, no emulator needed
./gradlew :app:assembleDebug
```

### See a fortnight of narration cues without an emulator

```sh
./gradlew :sky:previewNights -Plat=37.7749 -Plon=-122.4194 -Pnights=14 -Phours=4 -Pmode=sleep
```

```
Sat Aug 15  dark 21:03–01:00   moon 14% (up)
  21:03  the Andromeda Galaxy   rising      low in the northeast       alt 12.9°  mag 3.4
  21:51  the Eagle Nebula       culminating in the south               alt 38.5°  mag 6.0
  22:07  Vega                   culminating almost directly overhead   alt 88.9°  mag 0.0
  22:27  the Ring Nebula        culminating almost directly overhead   alt 85.3°  mag 8.8
  ...
```

Defaults to San Francisco and sleep mode; every knob has a default, so a bare
`./gradlew :sky:previewNights` works. Pass `-Pmode=stargazing` to see the same fortnight with the
visibility filters on — the Ring Nebula at magnitude 8.8 disappears immediately.

## Setup

- **Google Cloud TTS — required for any sound at all.** Ten minutes: create a project, enable the
  API, drop in a service-account key or an API key. Step by step in
  [`docs/gcp-tts.md`](docs/gcp-tts.md). Verify it before building anything with
  `python tools/check_tts_credentials.py`. Roughly three cents per script, cached forever after,
  and comfortably inside the free tier.
- **Spotify — optional.** The App Remote SDK is a hand-downloaded `.aar`; see
  [`app/libs/README.md`](app/libs/README.md). Without it the app narrates over whatever audio is
  already playing, which is a perfectly good way to develop.
- **Writing scripts — optional.** Add Markdown files to `content/scripts/` and
  `python tools/render_tts.py --dry-run` to validate them. See
  [`content/README.md`](content/README.md).

## Layout

```
astronomy/   vendored Astronomy Engine (MIT) — do not edit
sky/         catalog, night planner, mode rules, preview CLI  ← the interesting part, JVM-only
app/         Android app: TTS, audio focus, playback, Spotify, Compose UI
content/     narration scripts (Markdown + front matter), bundled verbatim
tools/       render_tts.py — validation and bulk voice auditioning
docs/        architecture.md, gcp-tts.md, sideloading.md
```

## Testing in daylight

A sleep app can only be exercised after dark, which makes a useful edit-run-listen loop impossible
during the day. **Settings → Testing → "Pretend it is later"** shifts the app's idea of the current
time by up to ±12 hours: the plan is computed for the shifted instant and cue times land in shifted
time, while the delays between them stay real. A banner on the main screen says so whenever it's on,
because a screen showing 22:14 at three in the afternoon is otherwise indistinguishable from a bug.

Putting it on a real phone: [`docs/sideloading.md`](docs/sideloading.md). From WSL, use wireless
debugging — the VM has no USB access.

## Next steps

1. Set up GCP credentials, open Settings, and audition voices with **Hear it** until one sounds
   right for 2am.
2. Run a night live and adjust the pacing — 12 minutes between cues and 10 cues a night are guesses.
3. Add the Spotify `.aar` and test the App Remote path end to end.
4. Fill in sleep-mode coverage for the objects that still fall through: Uranus, the Omega and Trifid
   nebulae, the Wild Duck Cluster, Triangulum, the Lagoon.
