# Narrated Night Sky

An Android sleep app that works out what's actually overhead from where you are, plays an ambient
music bed through Spotify, and ducks in a short planetarium-style narration when something worth
mentioning reaches its best moment for the night.

The concept and its reasoning are in [`initial_design.md`](initial_design.md). The build is
described in [`docs/architecture.md`](docs/architecture.md).

## Status

Scaffolded and building. Nothing has been run against a real sky yet.

| Piece | State |
| :--- | :--- |
| Sky engine (`:sky`) | Working, unit tested, verified against closed-form culmination altitudes |
| Catalog | 55 objects — planets, Moon, 20 bright stars, 28 deep-sky |
| Android app (`:app`) | Compiles, produces a 22 MB debug APK; not yet run on a device |
| Ducking / audio focus | Written, not yet exercised on hardware |
| Spotify App Remote | Written, **cannot compile until the SDK `.aar` is added** — see `app/libs/README.md` |
| Narration scripts | 12 written (`content/scripts/`) — enough to cover most cues on a mid-August SF night |
| Narration audio | None rendered yet, so the app currently narrates nothing |

## Getting started

Open the project in Android Studio and let it sync — it supplies its own JDK and Android SDK. From
the command line you need `ANDROID_HOME` pointing at an SDK with platform 37, then:

```sh
./gradlew :sky:test          # the part worth testing, no emulator needed
./gradlew :app:assembleDebug
```

### See a fortnight of narration cues without an emulator

```sh
./gradlew :sky:previewNights -Plat=37.7749 -Plon=-122.4194 -Pnights=14 -Phours=4
```

```
Sat Aug 15  dark 21:03–01:00   moon 14% (up)
  21:03  the Whirlpool Galaxy   descending  in the west-northwest      alt 45.7°  mag 8.4
  21:35  the Trifid Nebula      culminating low in the south           alt 29.2°  mag 6.3
  22:07  Vega                   culminating almost directly overhead   alt 88.9°  mag 0.0
  ...
```

Defaults to San Francisco; every knob has one, so a bare `./gradlew :sky:previewNights` works.

## Optional setup

- **Spotify** — the App Remote SDK is a hand-downloaded `.aar`; see
  [`app/libs/README.md`](app/libs/README.md). Without it the app narrates over whatever audio is
  already playing, which is a perfectly good way to develop.
- **Narration audio** — write scripts in `content/scripts/`, then
  `python tools/render_tts.py --dry-run` to check them and drop `--dry-run` to render. See
  [`content/README.md`](content/README.md).

## Layout

```
astronomy/   vendored Astronomy Engine (MIT) — do not edit
sky/         catalog, night planner, preview CLI   ← the interesting part, JVM-only
app/         Android app: audio focus, playback, Spotify, Compose UI
content/     narration scripts (Markdown + front matter)
tools/       render_tts.py — scripts to bundled audio
docs/        architecture notes
```

## Next steps

1. Render the twelve existing scripts and hear one duck under real music.
2. Run a night live and adjust the pacing — 12 minutes between cues and 10 cues a night are guesses.
3. Add the Spotify `.aar` and test the App Remote path end to end.
4. Expand the catalog's narrated coverage; objects without clips are planned but stay silent.
