# Drop the Spotify App Remote SDK here

The Spotify App Remote SDK is **not published to Maven** — Spotify distributes it as a `.aar` you
download by hand after accepting their developer terms. That is why this directory exists.

## Setup

1. Download the App Remote SDK from <https://developer.spotify.com/documentation/android>.
2. Put `spotify-app-remote-release-x.y.z.aar` in this directory.
3. Register an app in the [Spotify developer dashboard](https://developer.spotify.com/dashboard),
   add the redirect URI `nightsky://callback`, and add your device's SHA-1 fingerprint.
4. Put the client id in `local.properties` at the repo root (git-ignored):

   ```properties
   spotify.clientId=your_client_id_here
   spotify.redirectScheme=nightsky
   ```

5. Re-sync Gradle.

## What happens without it

Everything still builds and runs. `app/build.gradle.kts` detects that no `.aar` is present, leaves
`app/src/spotify/kotlin/` out of the compilation, and `MusicControllers` falls back to
`NoOpMusicController`. The app then narrates over whatever audio is already playing — ducking is a
system-level mechanism and works regardless of which app owns the music.

That fallback is the reason `SpotifyMusicController` is instantiated reflectively: `src/main` must
never name a class that might not be compiled.
