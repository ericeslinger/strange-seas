# Narration content

Scripts live here as plain Markdown. `tools/render_tts.py` turns them into the audio the app
bundles. Nothing is generated on the device — on-device TTS sounds flat, and the whole point is the
mood.

## Naming, which is also the wiring

A script's front matter determines its output filename, and the filename is the only thing
connecting content to code:

```
content/scripts/<id>__<kind>__<variant>.md
        ↓  tools/render_tts.py
app/src/main/assets/narration/<id>__<kind>__<variant>.mp3
        ↓  NarrationLibrary parses the filename
SkyCatalog entry with the matching id
```

- **`id`** must match a `SkyObject.id` in `sky/src/main/kotlin/.../SkyCatalog.kt`. If it doesn't,
  the clip is bundled and never played.
- **`kind`** is `rising`, `culminating`, `descending`, or `any`. The app prefers a clip written for
  the event kind it's narrating and falls back to `any`.
- **`variant`** lets several takes exist for the same object and kind; the app picks one at random
  so a repeat visit doesn't repeat verbatim.

An object with no clip still shows up in the app's timeline, marked "no narration yet", and is
silently skipped at its cue. That is intentional — content and code advance independently.

## Writing

- **Length: 170–210 words**, which lands around 90–100 seconds at the pacing the renderer uses.
  Long enough to say one real thing, short enough that a half-asleep listener doesn't lose the
  thread.
- **One idea per script.** Not a survey of the object — the single fact that would make someone open
  their eyes.
- **Second person, present tense, where-to-look first.** Open by placing it in the sky, because the
  listener may actually be looking.
- **No calls to action, no questions, no sign-off.** End on an image and stop.
- **Numbers sparingly, and spelled the way they're said** — "twenty-five thousand light years", not
  "25,000 ly". The TTS reads what you write.
- **Be honest about uncertainty.** Where the science has moved (Albireo probably isn't a binary),
  say so; it's more interesting than the tidy version.

## Rendering

```sh
python tools/render_tts.py --dry-run                      # parse and cost-check, render nothing
python tools/render_tts.py --list-voices --engine google  # find a voice name
python tools/render_tts.py --engine google --voice en-US-Chirp3-HD-Charon
python tools/render_tts.py --engine elevenlabs --voice <voice_id> --only vega
```

Existing output is skipped unless you pass `--force`, so re-running is cheap and safe. The current
twelve scripts total about 12,400 characters — well inside Google's monthly free tier, and a few
cents at ElevenLabs API rates. The full library imagined in `initial_design.md` is roughly a million
characters, which is where the per-character pricing starts to matter.

The renderer also checks every script's `id` against `SkyCatalog.kt` and fails if one has no match.
That is the only guard on the filename wiring — a renamed catalog id would otherwise orphan its
audio in complete silence.

## A note on repo size

Rendered audio is committed (see `.gitignore` for why). At a hundred or so clips that's fine. If the
library grows past roughly 200 MB, move `app/src/main/assets/narration/` to Git LFS before it
becomes painful to clone.
