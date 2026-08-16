# Spotify App Remote

The app never streams audio itself. It asks the installed Spotify app to play a playlist and then
ducks under it. That is what keeps the project clear of streaming licences, an audio pipeline and
offline caching — at the cost of Spotify needing to be installed, logged in, and **Premium**.

## Which SDK this is

Spotify ships two unrelated things, and searching for "Spotify Android SDK" turns up both:

| | What it does | Used here |
|---|---|---|
| **App Remote SDK** | Controls playback inside the installed Spotify app over IPC | **Yes** |
| **Auth SDK / Web API** | OAuth tokens for `api.spotify.com` (search, playlists, volume) | No |

Only App Remote is wired up. It is worth knowing what it *cannot* do, because it bounds the
product: it exposes play, pause, resume, seek, skip, shuffle and repeat, and **no volume control at
all**. That is why `MusicUnderNarration` offers a full stop rather than a deeper dip — see
`app/src/main/kotlin/com/pfooti/nightsky/data/MusicUnderNarration.kt`.

## 1. Register the app

At the [developer dashboard](https://developer.spotify.com/dashboard), **Create app**. Then in
**Settings**:

- **Redirect URI** — `nightsky://callback`
  Must match `spotify.redirectScheme` in `local.properties`. App Remote authorises through the
  installed Spotify app, so no intent filter is needed on our side.
- **Android package name** — add **both**, or debug builds will fail to authorise:

  | Build | Package |
  |---|---|
  | debug | `com.pfooti.nightsky.debug` |
  | release | `com.pfooti.nightsky` |

  The `.debug` suffix comes from `applicationIdSuffix` in `app/build.gradle.kts`. Spotify checks
  the *application id*, so registering only the release one leaves every debug build rejected.

- **SHA-1 fingerprint** — for this machine's debug keystore:

  ```
  DC:CE:40:90:8C:22:00:EF:DB:82:C5:9D:14:3A:BE:E4:D9:09:05:3C
  ```

  Regenerate it any time with:

  ```sh
  keytool -list -v -keystore ~/.android/debug.keystore \
      -alias androiddebugkey -storepass android -keypass android | grep SHA1
  ```

  This fingerprint is per-machine. A debug keystore created on another box has a different one and
  needs its own entry.

## 2. Add yourself as a user

New apps start in **Development Mode**, which admits only accounts you list explicitly — capped at
25. Under **User Management**, add the full name and email of the Spotify account on the phone.

This is the single most common cause of a connection that fails with nothing useful in the log.
Your own account is *not* automatically allowed just because you own the app registration.

## 3. Drop in the `.aar`

The SDK is not on Maven — Spotify distributes it as a file you download after accepting their
terms. Get it from the [Android SDK page](https://developer.spotify.com/documentation/android) and
put it in `app/libs/`:

```
app/libs/spotify-app-remote-release-x.y.z.aar
```

`app/build.gradle.kts` detects the file's presence and only then compiles
`app/src/spotify/kotlin/`. Nothing else needs changing.

## 4. Credentials

In `local.properties` at the repo root (git-ignored):

```properties
spotify.clientId=your_client_id_here
spotify.redirectScheme=nightsky
```

These become `BuildConfig.SPOTIFY_CLIENT_ID` and `BuildConfig.SPOTIFY_REDIRECT_URI`. There is no
client *secret*: App Remote authorises through the Spotify app, and a secret in an APK would not be
one anyway.

## 5. Rebuild and verify

A plain incremental build will not pick up a newly added `.aar`, because whether the source set
exists at all is decided at configuration time:

```sh
./gradlew --stop && ./gradlew :app:assembleDebug
```

Then confirm Gradle actually saw the `.aar`. This flag is what gates the whole integration, so it
is the authoritative answer:

```sh
grep SPOTIFY_SDK_PRESENT \
    app/build/generated/source/buildConfig/debug/com/pfooti/nightsky/BuildConfig.java
# => public static final boolean SPOTIFY_SDK_PRESENT = true;
```

Do **not** try to verify by listing the APK — `unzip -l ... | grep spotify` returns nothing even on
a correct build, because an `.aar`'s classes are dexed rather than kept as named entries. If you
want to see them, search the dex payloads instead:

```sh
unzip -p app/build/outputs/apk/debug/app-debug.apk 'classes*.dex' | strings -n 4 | grep -ci spotify
```

The other check is the app itself: with no `.aar`, the session screen says *"No music app
connected — narration will play over whatever is already on."* That line disappearing is the
signal that `SpotifyMusicController` is live.

Paste a playlist URI into **Settings → Spotify playlist URI** (right-click a playlist in the
desktop app → Share → Copy Spotify URI; it looks like `spotify:playlist:37i9dQZF1DWZd79rJ6a7lp`)
and start a night.

## What happens without any of this

Everything still builds and runs. `MusicControllers` falls back to `NoOpMusicController` and the
app narrates over whatever audio is already playing. Ducking is a system-level mechanism and does
not care who owns the music, so the core experience works with Spotify entirely absent — you just
lose "start the bed for me" and the Pause-under-narration option.

## Troubleshooting

| Symptom | Cause |
|---|---|
| `CouldNotFindSpotifyApp` | Spotify not installed. `<queries>` for `com.spotify.music` is already in the manifest — that is required on Android 11+ merely to *detect* it. |
| `UserNotAuthorizedException` | Account not added under User Management (step 2). |
| `AuthenticationFailedException` | Client id, redirect URI, package name or SHA-1 mismatch. Check the `.debug` package is registered. |
| Connects, but `play()` does nothing | Free account. App Remote can observe playback on Free but only Premium may command it. |
| `SpotifyMusicController` not found | No `.aar` in `app/libs/`, or Gradle reused a configuration-cache entry from before it was added. |

`SpotifyMusicController` is loaded reflectively precisely because it may not exist: `src/main` must
never name a class that might not be compiled. Do not reference it directly.
