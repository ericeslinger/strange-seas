# Working in this repo

**Read `PROGRESS.md` first.** This file is conventions and traps; that one is where the work
actually is — current state, the decisions behind it, and what is next.

Read `docs/architecture.md` before changing anything in `:sky` — the planner samples rather than
searches, and that choice is load-bearing.

## Build and test

```sh
./gradlew :sky:test          # fast, no Android SDK needed — run this for any engine change
./gradlew :app:assembleDebug # needs ANDROID_HOME with platform 37
./gradlew :sky:previewNights -Pnights=14   # eyeball the scheduler's output
npm run gate                 # the console/functions side: build + every test + spec typecheck.
                             # There is no CI (deliberate, solo dev) — run this before committing
                             # any change under packages/.
npm run e2e                  # Playwright journeys; owns its own emulators on separate ports
```

`:sky` is deliberately Android-free. Keep it that way: anything that needs a `Context` belongs in
`:app`.

**`:app` is unparked** (2026-08-19): the journeys pass on the `nightsky` AVD and gate pushes
again (`APP_PARKED=0` in `hooks/pre-push`). If the AVD won't boot, `/dev/kvm` is usually the
reason — after a Windows restart run `sudo modprobe kvm_intel && sudo chmod 666 /dev/kvm`.

## Things that will bite

- **Do not apply `org.jetbrains.kotlin.android`.** AGP 9 has built-in Kotlin support for Android
  modules and fails the build if that plugin is also applied. The JVM modules (`:sky`,
  `:astronomy`) still use the standalone `kotlin("jvm")` plugin.
- **Never declare a `class` in `app/build.gradle.kts`.** A top-level class declaration silently
  truncates the rest of the script — everything after it, `dependencies { }` included, stops being
  applied, with *no error whatsoever*. It presents as hundreds of "Unresolved reference" errors in
  app sources while the build script itself looks fine. Custom task types belong in `buildSrc/`.
- **Do not edit `astronomy/src/.../astronomy.kt`.** It is an unmodified vendored copy; wrap
  behaviour in `:sky` instead. See `astronomy/README.md` for the update procedure.
- **`defineStar` mutates process-global state.** Astronomy Engine has eight star slots. `SkyEngine`
  serialises access behind a lock and only uses `Star1`. Don't call it anywhere else.
- **Twilight uses unrefracted altitude, object positions use refracted.** Mixing them shifts dusk by
  a couple of minutes. `SkyEngine.sunAltitude` is the unrefracted one.
- **Narration is wired by front matter, not filename.** A script only plays if its `id` matches a
  `SkyObject.id` in `SkyCatalog`; renaming a catalog id orphans it silently. The admin console's
  Health panel is the standing check (it reads `packages/schema/src/catalog.json` — regenerate
  with `./gradlew :sky:exportCatalog` after any catalog change and commit the result).
  `python tools/render_tts.py --dry-run` still works for the git mirror.
- **`mode` is a hard filter on scripts.** A `stargazing` script must never be read to someone in
  sleep mode. Sleep is the default mode, so a new object needs a `mode: sleep` script to be heard
  at all.
- **Narration audio is synthesised at runtime**, cached under a hash of the text *and* voice
  settings. Nothing is pre-rendered into the APK; `tools/render_tts.py` is now only for validation
  and bulk auditioning.
- **`SpotifyMusicController` is loaded reflectively** and lives in a source set that is only compiled
  when `app/libs/*.aar` exists. Never reference it by name from `src/main`.
- **`hooks/pre-push` skips the Android journeys while `:app` is parked.** `APP_PARKED=1` at the top
  of the hook stands down that half only; the backend emulator specs still gate every push. Flip it
  to `0` to unpark — do not reach for `--no-verify`, which drops the gates that still work. And do
  not repair `:app` just to get a green build; record what moved under it instead.

## Google Cloud TTS

`python tools/check_tts_credentials.py` is the fastest way to tell whether a credential problem is
in the app or in GCP. It mirrors the app's auth flow exactly.

There is **no Text-to-Speech-specific IAM role** — `roles/texttospeech.user` does not exist and
granting it errors. None is needed: a service account in a project with the API enabled can call it
with no policy binding at all (confirmed). If a stricter org policy refuses it,
`roles/serviceusage.serviceUsageConsumer` is the narrow fix. Details in `docs/gcp-tts.md`.

## Gemini for scriptwriting

Different API, different auth, **different service account** — `docs/gcp-gemini.md`. The account
that calls Cloud TTS today is the Cloud Functions gen2 default (the Compute Engine default
account), not `nightsky-tts@`, which is dead. The scriptwriting agents get their own
`nightsky-admin@` identity so a bug in `synthesize` cannot reach the model API.

Vertex AI, not an AI Studio key: `aiplatform.googleapis.com` is already enabled and this way
nothing new has to be stored. `python tools/check_gemini_credentials.py` impersonates the service
account and translates each of the usual IAM failures into the command that fixes it.

**Never name a model in the app or in a stored setting.** Model ids are retired on Google's
schedule; the pipeline names a role and resolves it to a model server-side, exactly as voices work.

## Testing

`UserSettings.clockOffsetHours` shifts the app's "now" so a session can be run in daylight. The
offset is applied in `SessionController` from the settings snapshot it already reads — deliberately
not from shared mutable state, so a plan built at one offset can never be waited on at another.
Anything that needs the current time inside a session must go through `now(userSettings)`.

## Modes

`ViewingMode.SLEEP` is the default and the real product. Sleep mode switches off the magnitude
and moonlight filters entirely — nothing has to be *visible* to someone with their eyes closed —
but keeps the altitude floor, because a cue still has to be true. See the table in
`docs/architecture.md`.

**The app no longer has a posture toggle** (N6, 2026-08-21): `:app` always plans in SLEEP, and
`STARGAZING` survives only as dead code in `:sky` (removing it is an engine decision) and as the
`mode` value on scripts — which is still the hard filter, so a `stargazing` script is never read
to anyone.

When adding engine behaviour, ask which mode it belongs to rather than applying it to both.

## Conventions

- Kotlin sources live under `src/main/kotlin`, not `src/main/java`.
- Versions go in `gradle/libs.versions.toml`, never inline in a build script.
- Comments explain *why*, especially where a simpler-looking approach was rejected — several
  choices here (sampling, reflection, refraction handling) look odd without their reasons.
