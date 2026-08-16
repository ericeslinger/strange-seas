# Working in this repo

Read `docs/architecture.md` before changing anything in `:sky` — the planner samples rather than
searches, and that choice is load-bearing.

## Build and test

```sh
./gradlew :sky:test          # fast, no Android SDK needed — run this for any engine change
./gradlew :app:assembleDebug # needs ANDROID_HOME with platform 37
./gradlew :sky:previewNights -Pnights=14   # eyeball the scheduler's output
```

`:sky` is deliberately Android-free. Keep it that way: anything that needs a `Context` belongs in
`:app`.

## Things that will bite

- **Do not apply `org.jetbrains.kotlin.android`.** AGP 9 has built-in Kotlin support for Android
  modules and fails the build if that plugin is also applied. The JVM modules (`:sky`,
  `:astronomy`) still use the standalone `kotlin("jvm")` plugin.
- **Do not edit `astronomy/src/.../astronomy.kt`.** It is an unmodified vendored copy; wrap
  behaviour in `:sky` instead. See `astronomy/README.md` for the update procedure.
- **`defineStar` mutates process-global state.** Astronomy Engine has eight star slots. `SkyEngine`
  serialises access behind a lock and only uses `Star1`. Don't call it anywhere else.
- **Twilight uses unrefracted altitude, object positions use refracted.** Mixing them shifts dusk by
  a couple of minutes. `SkyEngine.sunAltitude` is the unrefracted one.
- **Narration is wired by filename.** A clip only ever plays if its `id` matches a `SkyObject.id` in
  `SkyCatalog`. Renaming a catalog id orphans its audio silently.
- **`SpotifyMusicController` is loaded reflectively** and lives in a source set that is only compiled
  when `app/libs/*.aar` exists. Never reference it by name from `src/main`.

## Conventions

- Kotlin sources live under `src/main/kotlin`, not `src/main/java`.
- Versions go in `gradle/libs.versions.toml`, never inline in a build script.
- Comments explain *why*, especially where a simpler-looking approach was rejected — several
  choices here (sampling, reflection, refraction handling) look odd without their reasons.
