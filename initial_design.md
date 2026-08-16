# Sky Sleep App — MVP Sketch

*Narrated "what's overhead" sleep app, planetarium-style narration over ambient music* *Drafted August 12, 2026*

## Concept recap

Android app that tracks what's currently rising/culminating/setting from the user's location, plays dreamy synth-drone-style music (Jonn Serrie inspiration) via Spotify, and ducks in short narrated segments about the object currently overhead — planetarium-show style, not a lecture.

## MVP Architecture

**1\. Sky event engine** — runs locally, computes rise/set/culmination times for the night's visible objects (bright stars, planets, Moon, a curated set of Messier objects) for the user's lat/long, and fires a "narrate this now" event at the right moment.

- **Library: Astronomy Engine** (cosinekitty/astronomy, MIT license, free)  
  - Native Kotlin support — direct fit for Android, no bridging needed  
  - Computes Sun/Moon/planet positions, rise/set/culmination, equinoxes, constellations  
  - For deep-sky objects (Messier etc.) not covered by the library, you'll need a static catalog (RA/Dec \+ magnitude) and compute altitude/azimuth yourself using the library's coordinate transforms — this is normal and well-documented  
  - GitHub: github.com/cosinekitty/astronomy

**2\. Narration content** — pre-written scripts (I can draft these), pre-rendered to audio via TTS, not generated live on-device (on-device TTS sounds flat and would kill the mood).

**3\. Playback layer** — two audio sources, mixed:

- Spotify (or another streaming source) for the ambient/drone music bed  
- Your app's own narration audio clips, ducking the music under them

**4\. Audio focus / ducking** — Android `AudioManager` with `AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK`, which lowers Spotify's volume during narration and restores it after, rather than pausing playback. This is the mechanism that makes the MVP feel intentional rather than janky.

## Spotify Integration

- **Spotify Android App Remote SDK** (developer.spotify.com/documentation/android) is the current, actively supported SDK for controlling Spotify playback from a third-party Android app.  
  - Lets your app see what's playing, start/stop, and select a playlist, while Spotify runs in the background on the same device.  
  - Important constraint: it requires the Spotify app installed and running on the device — it does not stream audio directly into your app. This is fine for your use case (set a playlist, let it loop) but means you're not licensing/streaming audio yourself, which is actually a big simplification (no Spotify streaming license needed for this pattern).  
  - The older "mobile streaming SDK" (direct audio streaming into a third-party app) was sunset in 2022 — not an option anymore, so App Remote is the correct and only current path.  
- Practically: your app opens with the user's chosen sleep playlist on repeat via App Remote, then runs its own narration timer on top, ducking Spotify's audio during each clip.

## Text-to-Speech (for pre-rendering narration)

You'll batch-render your scripts once (not per-session), so cost is one-time-ish, then re-render only when you add/edit content.

**Option A — ElevenLabs** (best voice quality/mood fit for this project)

- Pricing is per-character, with monthly plans bundling credits:  
  - Free: \~10,000 credits/mo (\~10 min), no commercial license  
  - Starter: $5/mo — cheapest tier with commercial rights  
  - Creator: $22/mo, \~30,000 credits (\~30 min Multilingual / \~60 min Flash)  
  - Pro: $99/mo, \~500,000 credits (\~500 min Multilingual / \~1,000 min Flash), 44.1kHz PCM API output  
  - Scale: $299/mo, \~1.8M credits  
  - Raw API rate (pay-as-you-go, outside subscription): \~$0.10/1,000 characters (Multilingual v2, higher quality) or \~$0.05/1,000 characters (Flash/Turbo, faster/cheaper, still very good)  
  - Rough estimate: your full \~175,000-word script library ≈ 1,000,000 characters ≈ $50–100 one-time at API rates, or covered incrementally by a Creator/Pro monthly plan while you're actively producing content  
  - Docs: elevenlabs.io/docs, pricing: elevenlabs.io/pricing

**Option B — Google Cloud Text-to-Speech** (cheaper, still solid quality, integrates natively if you're already in GCP)

- Pay-per-character, no subscription required:  
  - Standard/WaveNet voices: $4 per 1M characters (WaveNet dropped to Standard pricing in early 2026\)  
  - Neural2 voices: $16 per 1M characters  
  - Chirp 3: HD voices (newest, most natural): $30 per 1M characters  
  - Free tier: 4M characters/mo (Standard) or 1M characters/mo (WaveNet/Neural2/Chirp), renews monthly  
  - New account credit: $300 across all GCP services  
  - Rough estimate: your full script library (\~1M characters) would likely be entirely free-tier or a few dollars even on Chirp 3 HD  
  - Docs: cloud.google.com/text-to-speech/docs

**Recommendation for MVP**: prototype your first season's worth of scripts (\~15–20k words) in both ElevenLabs (Flash model, cheap) and Google Chirp 3 HD, A/B the mood/tone against your music bed, then commit to one for the full library. Given the emphasis on a specific dreamy affect, ElevenLabs' voice design/cloning tools likely give more control over pacing and tone than Google's preset voices — but Google is nearly free at this scale, so it's worth the comparison.

## MVP Build Order

1. **Content**: write and lock the first season's script set (one location, \~3 months of sky) — I can draft this.  
2. **TTS**: render that season's scripts to audio files, bundle as app assets (no live API calls needed at runtime for MVP).  
3. **Sky engine**: integrate Astronomy Engine, compute tonight's rise/set/culmination for your fixed object list, schedule narration triggers.  
4. **Spotify**: integrate App Remote SDK, hardcode or let user pick one sleep playlist, set to repeat on app launch.  
5. **Ducking**: implement `AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK` around each narration clip playback.  
6. **Test**: run it live against an actual night sky and adjust timing/pacing.

## Costs to launch MVP (rough)

| Item | Cost |
| :---- | :---- |
| Astronomy Engine | Free (MIT license) |
| Spotify App Remote SDK | Free (requires user has Spotify app \+ account) |
| TTS for first season (\~20k words / \~130k characters) | $0–15 (Google) or \~$15–25 (ElevenLabs API rate) |
| Full 175k-word library (long-term) | \~$5–30 (Google) or \~$50–100 (ElevenLabs) |
| Android dev | Free (Android Studio) |

Total to a working MVP: effectively **just your time** — the paid pieces are all near-zero at this scale.

## Open questions for next session

- Which TTS voice actually nails the "planetarium narrator" mood — worth generating a few sample clips of the M14 script side by side.  
- Whether to hardcode a single curated sleep playlist or let the user pick/paste their own Spotify playlist URI.  
- Fixed object list for season 1 (I can propose one based on your latitude — Sunnyvale/South Bay).

