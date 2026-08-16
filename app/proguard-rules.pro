# The Spotify controller is loaded by name from MusicControllers, so R8 cannot see the reference.
-keep class com.eslinger.nightsky.music.SpotifyMusicController { *; }

# Spotify App Remote deserialises protocol types reflectively.
-keep class com.spotify.protocol.types.** { *; }
-dontwarn com.spotify.**
