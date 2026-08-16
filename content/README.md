# Narration content

Scripts live here as plain Markdown, bundled into the APK as-is and spoken by Google Cloud TTS on
the device. Synthesising at run time — rather than shipping fixed audio — is what lets the voice,
accent and reading speed be changed from the settings screen and heard on the very next cue.

## Front matter is the wiring

These files are bundled into the APK exactly as they are — `app/build.gradle.kts` points an asset
source directory straight at this folder — and the app reads them at run time, strips the front
matter, and sends the body to Google Cloud TTS. There is no build step and no generated copy.

```
content/scripts/*.md
        ↓  bundled verbatim as APK assets
NarrationScriptLibrary parses the front matter
        ↓  body text
Google Cloud TTS, synthesised on the device, cached  →  played, ducking the music
```

The filename is only a label for humans. What matters is the front matter:

- **`id`** must match a `SkyObject.id` in `sky/src/main/kotlin/.../SkyCatalog.kt`. If it doesn't,
  the script ships and is never spoken.
- **`mode`** is `sleep`, `stargazing`, or `any`, and is a **hard filter**. A "look low in the south"
  script read to someone with their eyes shut is worse than silence.
- **`kind`** is `rising`, `culminating`, `descending`, or `any` — a soft preference that falls back
  to an `any` take.
- **`variant`** lets several takes exist for the same object; the app picks one at random so a
  repeat visit doesn't repeat verbatim.

Convention for filenames is `<id>__<mode>__<kind>__<variant>.md`, matching the front matter.

An object with no script for the current mode still appears in the app's timeline, marked "no
narration yet", and is skipped at its cue. That is intentional — content and code advance
independently.

## The two modes

They are different registers, not the same script with different adjectives.

**`sleep`** is the default, and the reason the app exists. The listener's eyes are closed. Nothing
has to be visible, so the engine turns off the magnitude limit and the bright-Moon filter entirely
— a tenth-magnitude galaxy under a full Moon is exactly as imaginable as Vega. Write invitations,
not directions:

> Let your mind go up to it. Past the roof, past the weather, past the last of the aeroplanes — and
> then keep going, because it's further than that.

Never say "look". Never mention what is or isn't visible from a city. Land on an image that lets go
— the object carrying on perfectly well without the listener is a good closing note.

**`stargazing`** is for someone actually outside. Now visibility is the whole game, the engine
enforces magnitude and moonlight, and the script's first job is to place the object in the sky:

> Low in the south-east, there's a steady yellow point that isn't twinkling like the others.

## Writing

- **Length: 170–210 words**, which lands around 90–100 seconds at the default 0.9× reading speed.
  Long enough to say one real thing, short enough that a half-asleep listener doesn't lose the
  thread.
- **One idea per script.** Not a survey of the object — the single fact that would make someone open
  their eyes.
- **Second person, present tense.** In stargazing mode open by placing the object in the sky. In
  sleep mode open by inviting the listener toward it.
- **No calls to action, no questions, no sign-off.** End on an image and stop.
- **Numbers sparingly, and spelled the way they're said** — "twenty-five thousand light years", not
  "25,000 ly". The TTS reads what you write.
- **Be honest about uncertainty.** Where the science has moved (Albireo probably isn't a binary),
  say so; it's more interesting than the tidy version.

## Checking and rendering

The app renders its own audio, so nothing has to be rendered ahead of time. `tools/render_tts.py`
remains useful for validating scripts and for auditioning voices in bulk on a laptop:

```sh
python tools/render_tts.py --dry-run                      # validate + word/character counts
python tools/render_tts.py --list-voices --engine google  # find a voice name
python tools/render_tts.py --engine google --voice en-US-Chirp3-HD-Charon
```

Output goes to `build/rendered-narration/`, not into the APK.

`--dry-run` is the useful one: it checks the front matter, rejects unknown `mode`/`kind` values, and
fails if a script's `id` has no `SkyCatalog` entry. That last check is the only guard on the
content-to-code link, whose failure mode is otherwise complete silence.

See `docs/gcp-tts.md` for what synthesis costs. Short version: about three cents a script, cached
forever after, and the whole library fits several times over in the monthly free tier.
