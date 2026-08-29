# Progress and plan

A handoff document. `CLAUDE.md` says how to work in this repo; this says **what has been decided,
and why**. Written so a session with no prior context can pick up.

> **Migrated to GitHub issues, 2026-08-29.** Every open item in this file now lives as an issue in
> [the tracker][issues], and **the issue is the source of truth for its state** — what is next,
> what is blocked, what is done. This file keeps the *reasoning*: the decisions in §2, the record
> of what was built, and the arguments behind each item, which an issue is the wrong shape to
> hold. Each migrated item below carries its issue number.
>
> **New work is an issue, not a bullet here.** Read `CLAUDE.md` → "Where the work is tracked" first.

Last updated: 2026-08-20 (**the app UI pass is code-complete**: the app now wears the settled
design — postures as "Eyes closed / Eyes open", the four named registers with the server's
`renderKey` as the audio cache key, the nine-token night palette, Spectral + IBM Plex Mono
bundled, the Tonight screen rebuilt to the mock with the void presentation for eyes-closed
running nights, and an About screen holding the epigraph. 15/15 journeys green on the AVD.
`listClusters` was redeployed 2026-08-20, so prod serves `renderKey` and the app's
`"cluster|id"` fallback self-heals on the first successful call. **The manual phone check
happened 2026-08-20** on a real Pixel 9 Pro — see "Phone walkthrough" in §3 for what it
found. **Still held**: pushing the commits.)

**Update 2026-08-22 (planning only, no code):** three things are booked in
`frontend/PLAN.md` off Eric's research round — **N13** (a night becomes a few
constellation-anchored *tours* with stock directional cues between them; the engine half is
in §3 below), **N14** (audio tags — launch blocker 1 is answered), and **N15** (both providers'
batch tiers at half price, and the finding that Cloud TTS has none). **N12 is closed**: the
on-device voice sounds okay, which is not good enough to patch in.

**Update 2026-08-20 (cloud session), three things:** the walkthrough's items 1, 4 and 5
are fixed and 2 is half fixed (§3 marks each inline, and says why the other half was
reopened rather than built); the **admin console now wears the brand** — the night
palette and Spectral/Plex Mono, at desk density, so the two surfaces stop looking like
two products; and **N3, the catalog importer, is built** — 688 objects derived from
OpenNGC and HYG into `catalogObjects/`, see `tools/catalog/README.md`.

⚠ **The app-side changes in that session are not compile-checked.** The container had
neither the Android SDK nor a JDK 25 toolchain — `api.foojay.io` and `api.adoptium.net`
are both refused by its egress proxy, so `./gradlew :sky:test` cannot even resolve a
toolchain, let alone `:app`. `npm run gate` *is* green there and covers everything
console- and schema-side. **Run `./gradlew :sky:test :app:testDebugUnitTest` and the
journey suite on the laptop before trusting the Kotlin half.** Two new UI journeys were
written blind and are the first thing to check: `an_empty_corpus_is_not_reported_as_a_
missing_download` and `a_cue_with_no_script_says_which_kind_of_silence_it_is`.

Earlier: the app unparked 2026-08-19 (journeys gate pushes again, `APP_PARKED=0`); admin
console merged to `main` 2026-08-18 and went live for real the same day; N1 (wrong service
account) and N2 (backend → `packages/app-backend`) closed 2026-08-19. **The queued work lives
in `frontend/PLAN.md` §1 "Next up"** — N4, the narration pre-render pipeline, is the open
item there (Gemini-TTS at ~120s per narration cannot be synthesised live at cue time).

**The admin console now exists** (merged to `main`, all five phases built and tested): scripts
with versions/publish/rollback, corpus health, voice clusters, audition, spend metering + panel,
and the scriptwriting harness. Its handoff document is `frontend/PLAN.md` — read that for
everything console-side, including the deploy checklist of human steps. Firestore is now the
source of truth for script text; `content/scripts/` is a git mirror written by
`tools/export_scripts.mjs`, and `tools/seed_scripts.py` is import-only.

## The Android app was parked (2026-08-18 → 2026-08-19); this section is now history

**Update 2026-08-19: unparked.** All 14 journeys pass on the `nightsky` AVD and `APP_PARKED=0`
in `hooks/pre-push`, so pushes gate on `:app:connectedDebugAndroidTest` again. The last two
failures were just the Strange Seas rename — the journey test still asserted the old app name.
The `/dev/kvm` loss was solved by `nestedVirtualization=true` in `.wslconfig` plus
`sudo modprobe kvm_intel && sudo chmod 666 /dev/kvm` inside WSL (the module does not autoload;
expect to re-run that pair after a Windows restart).

**Update 2026-08-18 (late):** the app pass began. `:app:assembleDebug`, the unit tests, and
`:app:assembleDebugAndroidTest` all **build green again** — the "does not build" state below was
entirely the stale-checkout Gradle residue (the dexing-transform trap: fixed by deleting
`sky/build`, `app/build`, `astronomy/build` and `.gradle` after the repo moved on disk; nothing in
source was wrong).

The original park rationale, kept for the record:

**`:app` is parked, and its journey suite does not currently build.** This is a chosen state, not a
regression, and it will stay that way for a while.

The work is in the admin plane: backend storage and the admin surface are both being reworked, and
that will move the callable API and the emulator wiring underneath the app. Fixing `:app` to match
an interface that is still changing would mean fixing it repeatedly. So the app holds still at what
it was, and once the backend settles it gets a single deliberate pass — updating it to what is
actually wanted long-term rather than to whatever the API happened to look like on the way through.

What this means in practice:

- **`hooks/pre-push` stands its android half down** via `APP_PARKED=1` at the top of the hook. The
  backend emulator specs still gate every push; only `:app:connectedDebugAndroidTest` is skipped.
  This is deliberate rather than a blanket `--no-verify` habit — a hook that must be bypassed to
  push is a hook that stops gating the things that *do* still work. Unparking is flipping that one
  line back to `0`; both paths are exercised and the unparked one is unchanged.
- **A red `:app` build says nothing about the change you just made.** Do not treat it as a signal.
  There is a real failure in it today — the dexing transform is handed a path from a checkout
  location that no longer exists (`/home/eslinger/narrated_night_sky/…` rather than
  `/home/eslinger/code/…`), surviving a config-cache clear and `--no-build-cache`. It is a stale
  Gradle daemon or transforms-cache entry, not a source problem, and it is not worth chasing until
  the app pass begins.
- **`npm run gate` is the gate that counts** while this lasts — that plus `./gradlew :sky:test`,
  which is Android-free and still meaningful. `:sky` is *not* parked; the engine is fine.
- **Do not quietly repair the app** to make a build go green. When the API shifts under it, record
  what shifted; the app pass will consume that list.

---

## 1. What the app does today

A sleep app that narrates the real sky above you. It plans a night, waits, and ducks a spoken
narration in over an ambient music bed at each cue. Verified working end to end on a Pixel 9 Pro.

| Area | State |
|---|---|
| Night planning (`:sky`) | Works. Samples rather than searches — see `docs/architecture.md`. |
| Narration | Gemini-TTS through the Cloud Function proxy; cached on disk by script id, revision and render signature. |
| Music bed | Spotify App Remote. Connects, plays, ducks or pauses. |
| Headphone handling | Disconnect pauses the night; media buttons pause/resume. |
| Settings | Three panels: Narration, Astronomy, Music. |
| Sign-in | Google via Credential Manager; a dev path against the Auth emulator. |
| Server side | **Deployed and proven end to end.** See §4. |

**Not yet true of it:** there is no subscription and no spend metering. All three wiring stages
are done — sign-in, speech through the proxy, and scripts from Firestore. The app bundles no
scripts and holds no credential.

**No credential ships in the app any more.** Verified against the built APK: no service-account
file, and no `ServiceAccountAuth` class in the dex.

### Build and versions

AGP 9.3.1 · Kotlin 2.4.10 · Gradle 9.7 · JDK 25 (Temurin) · compileSdk 37 · minSdk 26 ·
applicationId `com.pfooti.nightsky` (debug builds get `.debug`).

```sh
./gradlew :sky:test :app:testDebugUnitTest   # fast, no device needed
./gradlew :app:assembleDebug
./gradlew :sky:previewNights -Pnights=14     # eyeball the scheduler
python3 tools/render_tts.py --dry-run        # the only check that scripts still match the catalog
```

---

## 2. Decisions made, and why

These are the ones that are load-bearing and non-obvious. Reversing any of them should be a
deliberate act.

### Planning reaches a full day ahead

`NightPlanConfig.planHorizonMillis` (24h) is a **search bound, not a session length**. It replaced
`sessionDurationMillis`, which measured its window from *now* — so a plan built at noon closed
hours before dusk opened it, giving an inverted range and an empty timeline all afternoon.
`maxEvents` is what bounds how much actually gets said.

Consequence: the "Session length" setting is gone. A night now runs dusk to dawn, and the wake-lock
ceiling was raised from 10h to 24h to match.

### Long-press a cue to hear it now

A testing affordance that turned out to be the main development loop. It goes through the *same*
synthesise → duck → play path as a scheduled cue, so what gets tuned is what runs. It deliberately
records no history: a previewed object is still owed its real cue, and counting an audition against
the variety pass would quietly change tomorrow's sky.

### Sleep mode drops visibility filters, keeps the altitude floor

Nothing has to be *visible* to someone with their eyes closed, so magnitude and moonlight stop
mattering. The floor stays because a cue still has to be **true**. This invariant has survived every
relaxation and should survive the next one (§3, daylight objects).

### Postures, not preferences

The mode switch is **Eyes closed / Eyes open**, and it is the only setting most people should ever
touch. It names something a person actually knows about themselves; nobody knows what magnitude
limit they want.

Each posture sets a bundle — magnitude and moonlight filters, script `mode`, register, voice
cluster, pace, screen behaviour. The altitude floor is deliberately *not* in the bundle: it is the
invariant above, and a posture is not allowed to move it.

The corollary is what keeps it honest: **everything a posture sets stays individually reachable in
Advanced, and nothing in Advanced is required to have a good night.** Advanced is where you go to
disagree with a posture, not where the app hides its real settings. If a control can only be
reached there, either the posture should have set it or it should not exist.

*Update 2026-08-21:* the **Eyes-open posture is tabled** — pre-rendered narration cannot give real
sky directions, so stargazing needs a live-synthesis design first. Removal is booked as
`frontend/PLAN.md` N6; the principles in this section still bind whatever posture set survives.

*Update 2026-08-21 (later):* **N6 is done — the toggle is gone from `:app`.** Every plan runs in
`SLEEP`, the register defaults to Far Country (still overridable in Advanced), the void
presentation is unconditional while a night runs, and the timeline's two silences collapsed back
to one ("no narration yet") because with a single posture there is a single fix. `mode` remains
the hard filter on scripts and `ViewingMode.STARGAZING` remains in `:sky` as dead code.

### Everything has to survive greyscale

Android's Bedtime mode desaturates the whole screen, which is exactly when this app is running. So
hue may *reinforce* a state and may never be the only thing carrying it — the live cue is brighter,
heavier and has a bar, so it is still the live cue once the colour is gone.

The interface is red on near-black, for two independent reasons: astronomers work by red light to
protect dark adaptation, and red is the least sleep-disrupting light there is. The trap is that
saturated red is *dark* in luminance — the green channel carries most of the perceived brightness
and red has almost none of it — so an accent that looks vivid can collapse onto the same grey as
secondary text. The first draft of the palette did exactly that, at 1.09 contrast in greyscale.
Space the ramp by luminance, not by hue, and check a screenshot desaturated before believing it.

### Only the music's owner can make the music quieter

`AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK` says *duck*, never *how far*. Spotify picks its own depth and
App Remote exposes no volume control. Attenuating the media stream from the app does not help
either: narration rides the same stream, and on Bluetooth with absolute volume the change is
forwarded to the headphones and quietens everything.

So `MusicUnderNarration` offers **Duck** or **Pause**, and nothing in between. Raising baseline
narration volume is the only other lever, and it does work in practice.

### A fresh install with no network says so, and ships no fallback corpus

Scripts are fetched, cached to disk, and **never bundled**. So a first run with no connectivity has
genuinely nothing to say, and the Tonight screen says exactly that with a retry, rather than
showing an empty timeline that would read as a sky with nothing in it.

A bundled snapshot was considered and rejected: it would trade a clear one-off message for a
subtler failure where the app narrates a corpus that no longer matches the server. The case is rare
anyway — the app was just downloaded from the Play Store.

A failed *refresh* is different from a failed *first fetch*: it leaves the cache alone, because
losing a night's narration to a timed-out request would be worse than a slightly stale list.

### The app requests a script *id*, never text

The proxy (§4) reads script text from Firestore itself. The app names a script and how it wants it
read. This is what keeps the endpoint from being a general TTS oracle, and it is why sign-in alone
is enough security for a trusted-tester audience.

Selection stays on the device — it depends on viewing mode and event kind, which the app already
models — so the app syncs script **metadata** (id, objectId, mode, kind, revision) and no text.

Consequence: the on-device cache key becomes `scriptId | revision | renderSignature` instead of
`hash(text) | voice`. Simpler, and the phone no longer needs the text to compute it.

### Sign-in with Google only. No anonymous auth.

Anonymous accounts can be created by anyone running the app, without limit or approval — which is
exactly the door that disabling sign-ups closes, and closing it is what lets App Check wait. Adding
anonymous auth would reopen it and put Play Integrity back on the critical path.

With sign-ups disabled, an unknown Google account gets `auth/admin-restricted-operation`. Testers
are pre-created via the console or Admin SDK.

### App Check is deliberately off, with a written trigger

`ENFORCE_APP_CHECK = false` in `packages/app-backend/src/index.ts`. The reasoning: sign-in required + sign-ups
disabled + requests bounded to (existing script × validated voice) means an attacker needs one of a
handful of known accounts and still cannot synthesise text of their choosing.

**Turn it on before the audience stops being people you know.** That is the point at which "who is
calling" stops being answerable from the account alone.

### Style prompts live on the server as named presets

Gemini-TTS is steered by a natural-language instruction. A free-text prompt from the client would
mean unbounded cache keys, unbounded cost, and a way to make the narrator say things nobody wrote.
The app picks a name (`narration`, `sleep`, `whisper`); the server owns the words and can retune
them without an app release.

### The app names a register; the server owns the voice

Voices are picked through named clusters — `fieldnote`, `deep-field`, `far-country`, `close` — each
of which is a voice, a style preset and a pace, resolved server-side. The client never sends a
provider voice name. Provider voices launch, get renamed and get withdrawn on someone else's
schedule, and a setting that names one becomes a lie the day that happens. Same argument as the
style presets above; it just extends from the prompt to the voice selection.

There is still no narrator persona. What is named is the *register* — how a thing is said, not who
is saying it.

*Server side implemented (2026-08-17):* `synthesize` accepts `voiceParams: { cluster: "far-country" }`
and resolves the console-tuned mapping itself; `listClusters` serves the register names. The app
still sends explicit voiceParams today — switching its settings UI to registers is pending app
work, and both paths coexist until then.

Two consequences worth writing down. The cluster name must **not** reach the cache key: resolve to
a voice and style first, then hash, or a remapped cluster keeps serving the old voice off disk. And
no cluster may be named after a real broadcaster, however well the shorthand works in conversation —
publicity rights make a label in a settings screen a different thing from an internal note.

### Gemini-TTS is the voice; Chirp is the fallback; ElevenLabs is out

Settled by listening, 2026-08-16, on one script through every provider and control available.

- **Gemini-TTS won clearly.** A prose instruction is the only control that actually changes how a
  line is read, and the readings were better than anything else. It is the default provider.
- **Chirp 3 HD stays as a fallback** — cheaper and steadier, worth having if Gemini's bill or
  availability becomes a problem — but it has *no* expressive control beyond `speakingRate`.
- **Chirp's pause markup does not work.** It reads "[pause]" aloud, brackets and all. This was
  briefly mistaken for the tags working, because the extra words made the clip 10 seconds longer
  and duration was read as evidence. Only listening settles this kind of question. If it is ever
  wanted, `input.markup` is a different field from `input.text` and is the likeliest explanation.
- **ElevenLabs was dropped.** Good but not enough better to justify the cost and a second
  credential, and several of its voices were poor. The one thing it was uniquely suited to — an
  ASMR register — is a feature not being built. The implementation is in git history.

Gemini has no `speakingRate` at all, so pace lives in the prompt. That is why style presets are
server-side: they are the only pace control there is, and they can be retuned without an app build.

### Eyes closed wants a boring voice

Settled 2026-08-22, and it is the rule that decides what to do with every expressive control this
product is ever offered. Expressiveness is a feature of an *eyes-open* narrator, whose job is to
hold attention. Here the job is to release it, so the target is near-monotone and the good reading
is the unmemorable one. A tag, a prompt or a model that makes a line more interesting is a bug,
not an improvement — which is why the audio-tag vocabulary came out at two tags rather than the
sixteen the docs advertise, and why the `sleep` style preset was already retuned once away from
anything emphatic.

*Update 2026-08-22:* there is a second control after all — **inline audio tags**, which Gemini-TTS
reads and Chirp still speaks out loud. Same asymmetry, one layer down; see launch blocker 1 and
`frontend/PLAN.md` N14. Cloud TTS also now serves `gemini-2.5-pro-tts`,
`gemini-2.5-flash-lite-preview-tts` and `gemini-3.1-flash-tts-preview` beside the
`gemini-2.5-flash-tts` we use. **Cloud TTS has no batch tier**, which is why the pre-render
pipeline (N4/N15) will render through Vertex `generateContent` instead — half price, same ADC
identity, raw PCM and no `input.prompt` as the cost.

### Speed is quantised to 2 decimals

Not a nicety — a cost control. As an arbitrary float, `speed` is an unbounded cache-buster:
`0.9000001` and `0.9000002` are distinct billable syntheses against a fixed catalogue. Two decimals
is finer than anyone can hear and makes the reachable request space finite.

---

## 3. Roadmap

Everything above the launch line blocks shipping.

> **This section is migrated.** Its open items are issues now — `launch-blocker` for what is above
> the launch line, `post-launch` for everything below it. What survives here is why each one is
> wanted, which is the half an issue title cannot carry. Check the issue for state, this section for
> the argument.

### Phone walkthrough (2026-08-20): what the real device showed

First run of the new UI on actual hardware (Pixel 9 Pro, not the AVD). Install and launch were
clean — no crash, no `FATAL`, Firebase Auth signed in, and the design pass is visibly on the
device: Spectral + IBM Plex Mono, the night palette with its amber accent, "Eyes closed / Eyes
open" as the posture control. The engine is right too: Tonight computed *Dark from 20:54 to
05:29, Moon 60% lit and up* at 37.48/-122.17.

Getting adb attached was most of the work; the recipe that finally worked is written up in
`docs/sideloading.md` — **read that before trying wireless debugging on this machine, it does not
work here.**

**Update 2026-08-20 (cloud session): items 1, 4 and 5 are done, 2 is half done, 3 is
superseded by the catalog importer.** What follows is the original finding list, kept
because the reasoning behind each fix is in it; the state of each is marked inline.

The half of item 2 that was *not* done is the interesting one. "Show every known object
that has a backend entry" was decided when the catalog held 55 objects. The importer
landed in the same session and takes it to **688**, which turns "show everything" into a
scrolling wall that no half-asleep person will read — so the decision needs retaking
against the new size, and it is deliberately left open rather than implemented as
specified. What *was* built is the half that does not depend on how many rows there are:
the silences are now named, individually and in total.

Five items came out of it, in the order they matter:

1. ~~**The Tonight screen cannot say "there is nothing to narrate".**~~ **Done.** This is the big one.
   `ScriptCatalog.isEmpty` is just `_scripts.value.isEmpty()`, and `refresh()` assigns
   `_scripts.value = fetched` unconditionally. So a *successful* `listScripts` that returns zero
   rows is indistinguishable from a first run that never downloaded anything — both render
   `NoNarrationYet` (`app/src/main/kotlin/com/pfooti/nightsky/ui/session/SessionScreen.kt:600`),
   whose copy tells you "the first run needs a connection" even though the connection worked.
   Tapping **Download narration** therefore does nothing observable: spinner flashes, `lastError`
   clears, identical pixels. Reproduced independently via `adb shell input tap`, so it is not a
   mis-tap. The calls *do* reach the backend — `listScripts` and `listClusters` both show up in the
   Cloud Run logs.

2. **Tonight should list the upcoming 24 hours, and name the silences.** → [#19][19] *Half done —
   the silences are named; the "list everything" half is reopened, see the update above.* Decided
   during the walkthrough: show **every known object that has a backend entry**, and annotate the
   ones that cannot be spoken rather than dropping them — *"no script for posture / cluster"*, or
   *"no narration"*. Silently rendering nothing is indistinguishable from being broken, which is
   exactly how the session above went. `ScriptCatalog.narratedObjectIds(mode)` already exists "so
   the UI can mark the silent cues", so the data side of this is largely there.

   Built: a cue with no script now says *which* silence it is — `no script for eyes
   closed` when the object has been written about but not for this posture, `no
   narration yet` when nothing exists at all. Those are different problems and only the
   first is fixable by writing one more script, so reporting both as "no narration"
   hides the cheap fix inside the expensive one. The list header also counts them
   ("6 of 14 will pass in silence"), because the count is the part that says a quiet
   night is normal rather than broken.

3. **Only 14 of 55 catalog objects have scripts.** *Superseded: the importer takes the
   catalogue to 688, so the ratio is now 14 of 688 and the backlog is the point rather
   than the alarm — see `tools/catalog/README.md`.* `packages/schema/src/catalog.json` lists 55 ids;
   `content/scripts/` covers albireo, altair, deneb, m13, m16, m27, m31, m33, m45, m57, m8, moon,
   saturn and vega. All 14 do have `__sleep__any__` variants, which is the part that matters —
   sleep is the default mode and `mode` is a hard filter. Caveat: that mirror was last exported
   2026-08-16 (`ff74cd8`), *before* Firestore became source of truth, so it is indicative of what
   was migrated in, not authoritative for prod. **Working assumption going forward: the empty list
   is the unscripted catalog showing through, not a bug in the call.** With three-quarters of the
   catalog silent, "nothing to say tonight" is a normal state and the UI has to be honest about it.

4. ~~**Add success-path logging.**~~ **Done** — the catalogue refresh, the preview (with
   the language, which the walkthrough could not get from the server side), the night
   starting with its playable count, each cue as it is narrated, synthesis cache hits,
   `listClusters`, and the night finishing. The app logs failures (`ScriptCatalog` uses `Log.w` for
   "Catalogue refresh failed"), but nothing on the happy path — so a working session is invisible
   and the `adb logcat -s SessionController NarrationSynthesizer NarrationScripts
   MusicControllers` filter that `docs/sideloading.md` advertises for 2am debugging returns
   nothing. It also meant logcat silence during this walkthrough was ambiguous until the Cloud Run
   logs settled it.

5. ~~**Cosmetic: the Tonight header is too tight.**~~ **Done** — the rule now has air
   under it as well as over it, owned by the header so every screen state clears it by
   the same amount. "Dark from 20:54 to 05:29" sits flush against the
   divider under the "Tonight / EYES CLOSED / ⚙" bar. There is generous padding above the rule and
   effectively none below, while the gap beneath the summary is visibly larger — the block reads as
   clinging to the bar.

~~**Tabled:** which `language` value the `listScripts` call actually carried.~~ **Solved
2026-08-21, and it was exactly the hypothesised language-tag mismatch**: the phone was sending
`language=en-IN` (item 4's success-path logging answered in one line what the walkthrough could
not). The value came from a stored `tts_language` pref written by the *old* voice-picker UI —
an en-IN Chirp voice auditioned long ago — with no surviving UI able to change it, re-persisted
on every settings write. The corpus is `en-US` and language is an exact filter, so `listScripts`
returned a clean, successful zero. Fix: the `tts_language` DataStore key is retired (like
`viewing_mode`); the in-code `en-US` default is the only source until a real language feature
exists. Verified on the Pixel: `Catalogue refreshed for en-US: 29 scripts, 15 objects`.

### Launch blockers

1. **Chirp/Gemini markup.** → [#6][6] *Answered 2026-08-22; the build is booked as
   `frontend/PLAN.md` N14.* **Gemini-TTS honours bracketed markup inside `input.text`** — `[sigh]`,
   `[whispering]`, `[extremely fast]`, pause tags — *alongside* `input.prompt`, so tags compose with
   the style presets rather than replacing them. Chirp honours nothing and still reads brackets
   aloud, so the tagged text has to be a **second field** (`ttsText`) beside the plain prose, never
   one field stripped on the way out. Tagging is a fourth pipeline stage after the fact-check, and
   the thing that makes a post-fact-check stage safe — after N5 deleted the proofreader for exactly
   that hazard — is that it is insert-only: strip the tags from its output and the input must come
   back byte for byte.
2. **Cozy/humanising audio** → [#10][10] — breath, fingernail tapping, a whispered register. Likely
   an "add ASMR triggers" toggle. Nothing adult or risqué. Probably mixed locally in ExoPlayer
   rather than baked into synthesis, so toggling does not re-bill every clip.
3. ~~**Scripts in Firestore**~~ — done. The app holds metadata only and fetches it on launch;
   `content/scripts/` is still where they are authored, and `tools/seed_scripts.py` publishes them.
4. ~~**Ship no extractable credential**~~ — done. See §5.
5. **Paid-user gating** → [#8][8]: Firebase Auth + per-user monthly spend ceiling, set so
   subscription revenue covers hosting, fees and tax with margin. *Half done:* `synthesize` now
   records per-user spend (`usage/{uid}/months` + `/days`, `packages/app-backend/src/metering.ts`)
   and the admin console displays it with warning thresholds; the enforcement ceiling still needs
   building and will read those docs.
6. **Cache synthesis** → [#7][7] by script fingerprint + render signature into a storage bucket.
   Deferred until the Chirp bill justifies it; preliminary maths says it is affordable even for an
   8-hour all-night listener.
7. **Hard cap on TTS spend.** → [#9][9] See §6 — GCP has no true billing cap and this needs care.
8. **Tests, front end and back.** → [#12][12] (and [#11][11] — the 2026-08-20 app changes were never
   compile-checked). *The sentence that follows is stale and the issue says so: the journey suites
   and `npm run e2e` landed after it was written.* Nothing is tested above the unit level today.
   See §7.

### Script variety and how scripts get written

Backlog, but the direction to build toward. Listening to a night made the gap obvious: there is one
register, and the same objects are up night after night, so a regular listener hears the same
things said the same way.

The remaining work here is the corpus itself — [#14][14] to write it and [#15][15] for the
differentiation pass over it.

**Multiple script *types* per object**, not just multiple variants:

| Type | Sounds like |
|---|---|
| historical | "first recorded in 1823 by…" |
| scientific | "seventy-three light years out — about a twentieth of a parsec…" |
| informative | "a gas cloud forming stars, rather than the remnant of a dying one" |
| dreamy | the register the current scripts are written in |

Types are a filter (a listener picks what they like) *and* a variety axis (don't repeat a type too
often). They also loosen the narration/music ratio: two or three scripts about one object can be
spread across a night rather than played back to back, so an object being up again is not a
repeat.

**How they get written** is expected to be its own system rather than hand-authoring: research
agents (history, science, pop culture), writing agents, fact- and grammar-checking agents, and
finally style-shift agents that render the same researched content into planetarium and sleep
versions. Nothing here is needed yet, but choices should not foreclose it — in particular, a script
document should be able to carry its *type* and its provenance, not just its words.

*Update 2026-08-21:* that system now exists (PLAN.md M11–M17) and the first test batches revised
it: the grammar and style-shift stages are being **removed** (the proofreader changed nothing and
ran after the fact-check; the planetarium/stargazing shift is tabled with the posture — see the
posture note in §2), and the observed failure mode is *sameness* across independently generated
scripts, addressed by `frontend/PLAN.md` N11.

### The night is a sequence, not a list

**Done, apart from publishing the fixture corpus — [#13][13], which is also the switch that turns
tours on.** What follows is the design reasoning, kept.

**This is the work in progress, and the engine half of it is built** (2026-08-22). The grammar is
settled in **`docs/tour-grammar.md`** — read that before touching anything below; `frontend/PLAN.md`
N13 carries the build order. `SkyEngine.scheduleTours()` is the tour planner and it inverts what
`schedule()` optimises for, which was the point. It is **off by default** (`TourConfig.enabled`)
until the fixture corpus exists and the app can speak one; `./gradlew :sky:previewNights
-Ptours=true` is how to look at it meanwhile. It went to the front of the queue because the tour
design decides what the corpus must contain and what gets pre-rendered, so settling it after the
scripts are generated would mean generating the wrong ones. Steps 1–3 there are `:sky`-only and
need no Android.

Right now a plan is fourteen unrelated narrations spread as evenly as a 12-minute minimum gap and
a greedy score walk will spread them. Listening to that, the missing thing is not the scripts —
it is everything *between* them. What is wanted instead is a few **tours**: a stock line that
points the mind's eye somewhere ("turn your mind's eye to a spot high in the western sky"), music
holding it there, then three to five objects in that same patch of sky, then a long silence before
the next one.

Constellations are the unit, because they already divide the sky and because "here is the shape,
now closer in" is a structure someone can follow with their eyes closed. Consequences, in the
order they bite:

- **`schedule()` needs two gaps, not one.** Clustered bursts with long silences between them
  cannot be expressed by a single `minGapMinutes`; overloading it to mean both is how this gets
  quietly wrong.
- **`ObjectKind.CONSTELLATION` finally has to exist** — this is N3-leftover #2 becoming
  load-bearing rather than optional. A tour is anchored on a shape, so the shape has to be a thing
  the engine can plan. Position it by the brightness-weighted centroid `tools/catalog/` already
  computes; let `spanDegrees` widen the *phrase* ("spread right across the southern sky") and
  never move the anchor.
- **Planets are excluded from tours.** A wanderer is not a member of a shape, and the tour's whole
  premise is that the neighbourhood holds still. They get their own interludes between tours.
- **A member has to be re-positioned at the moment it is spoken.** This is the trap. Every event
  today carries the altitude and azimuth of its own best moment, which is trivially consistent
  because that is also when it is narrated. Inside a tour a member is spoken at anchor time plus a
  few gaps — up to half an hour later, by which point the sky has turned 7° — so carrying the peak
  position forward would produce a cue that is simply false. `schedule()` has to evaluate position
  at the assigned time and drop anything that has fallen through the altitude floor by its turn.
- **The plan has to stay reproducible.** The tour order wants randomness for variety, but a plan
  that cannot be regenerated from (date, location, history) cannot be pre-rendered against and
  cannot be resumed. Seeded from the local date, therefore — different tours on two nights with the
  same sky, identical tours when the same night is asked twice.
- **The directional lines are already enumerated.** `SkyEvent.positionPhrase` covers 16 compass
  points × 3 altitude bands plus the overhead case — 49 slots, and that is the entire reachable
  space. So the stock corpus is finite (a few phrasings each, ~250 clips with transitions and
  releases), pre-renderable once in the product voice, and chosen at cue time by lookup rather
  than synthesised. Any new phrasing must stay no more precise than its band, which is the
  existing invariant and the spec for the rest.

### After launch

- **Offline.** → [#21][21] Narration is fetched and cached per cue; a cold cache with no
  connectivity means silence, which is acceptable for now. The real fix is downloading a night's
  audio ahead of time — and it is only half a fix without the listener's Spotify playlist being
  available offline too.
- **Media card / control surface.** → [#20][20] The system card is Spotify's, so earbud play/pause
  reaches Spotify rather than the narration. Worst case is two apps to control; the worst *moment*
  is restarting narration at 3am. At minimum the app and notification should carry play/pause state.
- **Play Store subscription** → [#25][25], $3–5/month with an annual discount.
- **Whatever Spotify's side requires** → [#26][26] for a non-development-mode app.
- **soma.fm / brain.fm partnership** → [#28][28] — revenue share for streaming their ambient content
  in-app, while still letting users pick another provider.
- **Other music sources** → [#27][27]: YouTube Music and brain.fm first, then Apple Music/Tidal.
  `MusicController` already models the right shape, so this is a new implementation plus a selector,
  not a refactor.
- **Daylight objects toggle** → [#22][22] — narrate things that are up but invisible because the Sun
  is out. *"Just because the sun is up doesn't mean Orion isn't there."* This is a change to the
  planning **window**, not a new filter, so it will not fall out of `NightPlanConfig` the way the
  visibility filters did. Keep the altitude floor.
- **Spotify share-sheet target** → [#29][29] — share a playlist straight into the app.
  `SpotifyLinks.parse` already handles both link forms, so this is an `ACTION_SEND` intent-filter
  plus reuse.

---

## 4. Server side: deployed and working

`packages/app-backend/` (the "default" codebase, formerly `functions/`) is a TypeScript Firebase Functions codebase, **deployed to `narrated-night-sky` and
verified end to end on 2026-08-16**. Firestore holds the corpus. Nothing in the app uses it yet.

### What exists in the cloud

| Thing | State |
|---|---|
| APIs | firebase, cloudfunctions, run, artifactregistry, cloudbuild, eventarc, pubsub, firestore, identitytoolkit, secretmanager, **aiplatform**, texttospeech |
| Firestore | Native mode, `us-central1`, seeded with 26 scripts |
| Firestore rules | **Deny all client access.** Only the Admin SDK reads it. |
| Functions | `synthesize`, `listScripts`, `listVoices`, `listStyles` — all ACTIVE in `us-central1` |
| Android apps | `com.pfooti.nightsky` and `.debug` registered; debug carries SHA-1 and SHA-256 |
| Secret | `ELEVENLABS_API_KEY` exists but is unreferenced — safe to delete |
| Artifact cleanup | Images older than 3 days are deleted, so builds do not accumulate cost |
| Users | **Zero.** No sign-in provider is enabled yet. |

Base URL: `https://us-central1-narrated-night-sky.cloudfunctions.net/<name>`

### Verified, not assumed

- Unauthenticated calls are rejected: `{"error":{"status":"UNAUTHENTICATED"}}`.
- `listScripts({language:"en-US"})` returns 26 scripts, metadata only, no text.
- `synthesize` via **chirp** returned 295,008 bytes of valid MP3.
- `synthesize` via **gemini** (voice `Leda`, style `sleep`) returned 421,920 bytes of valid MP3.

Both syntheses were produced by the deployed function using **its own runtime identity**. That is
the whole architectural claim, and it now holds.

Testing used a temporary anonymous account: anonymous auth enabled, one throwaway user created,
then the user deleted and anonymous auth disabled again. The project is back to zero users.

### Callables

```
synthesize({ item, language, voiceParams })  -> { audioContent (base64 MP3), rendered }
listScripts({ language })                    -> metadata only, no text
listVoices({ provider, language })           -> per-provider catalogue
listStyles()                                 -> Gemini style presets
```

All require `request.auth.uid`. `language` is required everywhere — serving the wrong language is
worse than failing.

### Providers

Three, behind one interface in `packages/app-backend/src/providers.ts`, because which is worth paying for is a
listening decision:

| Provider | Endpoint | Auth | Notes |
|---|---|---|---|
| `gemini` | Cloud TTS `v1/text:synthesize` | ADC | **The default.** `input.prompt` + `voice.model_name`. **Ignores `speakingRate`** — pace is something you ask the prompt for. **Requires `aiplatform.googleapis.com`**, which the Cloud TTS docs do not mention; without it you get a 403 naming "Agent Platform API". |
| `chirp` | The same endpoint | ADC | Fallback. `speakingRate` and no other control. Pause markup does **not** work through `input.text` — it is read aloud. |

Both return base64 MP3 so the app has one decoding path. `listVoices` filters the shared Cloud TTS
catalogue by provider: Gemini's voices are single words (`Leda`, `Charon`, 30 of them with genders),
every other family is hyphenated (`en-US-Chirp3-HD-Leda`).

ElevenLabs was removed after the listening test — see §2. `ELEVENLABS_API_KEY` still exists in
Secret Manager and is no longer referenced; delete it whenever.

### Seeding

`tools/seed_scripts.py` pushes `content/scripts/` into Firestore (`scripts/{scriptId}`). Document id
is the filename stem, which already encodes object, mode and variant. Uses the REST API with a
`gcloud` token — nothing to install. Re-running it is idempotent (PATCH per document).

```sh
python3 tools/seed_scripts.py --dry-run     # 26 scripts, 26,353 characters
python3 tools/seed_scripts.py --emulator
python3 tools/seed_scripts.py
```

The character count cross-checks against `render_tts.py`, so the two text-normalisation paths agree.

### Deploying

```sh
firebase deploy --only functions --project narrated-night-sky
firebase deploy --only firestore:rules --project narrated-night-sky
```

The predeploy hook invokes `tsc` **directly rather than through `npm run build`**. Under
`firebase deploy`, npm runs the script through `/bin/sh` — dash on this machine — and it fails with
`/bin/sh: 0: Illegal option --`. It works fine when run by hand, which makes it a confusing hour if
you have not seen it before.

### What still needs a human

1. **Enable Google sign-in** in the Firebase console → Authentication → Sign-in method. This cannot
   be scripted: the admin API rejects `{"enabled":true}` with `INVALID_CONFIG : client_id cannot be
   empty`, and only the console auto-provisions the OAuth client. Until this is done,
   `app/google-services.json` has **zero `oauth_client` entries** and Google sign-in cannot work.
   **Re-download `google-services.json` afterwards** — that is what fills those entries in.
2. **Then** disable new sign-ups (Authentication → Settings → User actions), but only *after*
   signing in once, or you lock yourself out of your own project.
3. **Set the real ElevenLabs key** if that provider is wanted:
   `firebase functions:secrets:set ELEVENLABS_API_KEY`, then redeploy.

### Then, in the app

Firebase SDK and Google sign-in; swap `GoogleTtsClient` for a callable client; change the cache key
from `hash(text) | voice` to `scriptId | revision | renderSignature`; add the provider sub-panel to
the Narration settings tab. **Only once that works**, delete the embedded key (§5).

## 5. Known security state

**The app carries no Google credential.** The service-account private key that used to ship in
`assets/` is gone, along with the whole `TtsAuth` path; speech comes from the Cloud Function proxy,
authenticated by the signed-in user's token. Verified against the built APK: zero credential files,
no `ServiceAccountAuth` in the dex.

It was never committed — the path was never tracked and no blob for it exists in any commit tree —
so nothing needs purging from history. **Key `5aabc5f498d109f70057220552c4ca94ea339ab6` should now
be deleted** ([#30][30]), since nothing uses it:

```sh
gcloud iam service-accounts keys delete 5aabc5f498d109f70057220552c4ca94ea339ab6 \
    --iam-account=nightsky-tts@narrated-night-sky.iam.gserviceaccount.com
```

`ELEVENLABS_API_KEY` in Secret Manager is likewise unreferenced and safe to delete.

`local.properties`, `app/libs/*.aar` and the (now absent) service-account JSON are gitignored;
`app/google-services.json` is committed deliberately — see §2.

## 6. Open questions

*Open questions are issues too, labelled `question`. This section keeps the ones whose reasoning is
worth reading in place.*

**How to cap TTS spend.** → [#9][9] GCP has **no hard billing cap**. Budgets are alerts. The only
mechanism that truly stops spend is Budget → Pub/Sub → a function that detaches the billing account,
which is blunt (it kills everything) and lags by hours. The real per-API ceiling is **quotas**,
which can be *reduced* in Quotas & System Limits — that gives a hard per-minute cap but not a
per-month one. So the monthly ceiling has to live in the proxy's own metering, with the GCP quota as
a backstop against a runaway bug rather than the primary control.

**How fine-grained should user-facing TTS controls be?** → [#31][31] The three providers expose very
different parameters (Gemini has no speed; ElevenLabs has stability/similarity/style). Real users
probably want a subset. Undecided until the listening tests are done.

~~**Which audio tags belong in a sleep narration?**~~ **Answered 2026-08-22 (Eric, from his own
experimenting): two.** `[whisper]` before most sentences, `[breathe]` sprinkled between them, and
nothing else — see the section above. The exact spellings are still a listening call, because the
Gemini API guide and the Cloud TTS guide disagree (`[whispers]` vs `[whispering]`) and neither
claims to be exhaustive. `frontend/PLAN.md` N14 has the build.

---

## 7. Testing (planned)

Today there are unit tests for `:sky` and `:app`, and nothing above them. No test has ever
exercised a user journey, which is why every regression in this project so far was found by hand on
a phone.

### The seams already exist

Three, and they were not built for testing, which is why they are trustworthy:

- **`AppContainer`** is hand-rolled dependency injection. A test container swaps any collaborator
  without a DI framework.
- **`SessionController(realNow = ...)`** takes its clock as a parameter, so a night can be run in
  milliseconds without touching the device clock — which must never be shifted, since it breaks
  TTS JWT signing.
- **`MusicController`** is an interface with a working no-op. A recording fake is a few lines.

### Layers

| Layer | Runs on | Bounded by |
|---|---|---|
| Unit (`:sky`) | JVM, no device | Already exists. Planning, scoring, catalogue. |
| Unit (`:app`) | JVM, no device | Already exists. Settings, clock offset, script parsing. |
| Backend unit | Node, vitest | 17 specs. Validation, in 0.3s. |
| Backend emulator | Node + Firebase emulator | 13 specs. Auth gate, Firestore, fixtures. |
| Journey (controller) | Android emulator | 6 tests. Drive `SessionController` directly. |
| Journey (UI) | Android emulator | 5 tests. Drive the real Compose screens. |

### Journey tests: two layers, both written

`NightJourneyTest` drives `SessionController` directly — a cue synthesises, speaks and releases;
the bed starts and is handed back; a mid-clip pause stops the audio and resume carries on; in Pause
mode the bed stops *before* the words and restarts after; a failed synthesis does not end the night.

`UiJourneyTest` drives the real Compose screens through `ActivityScenario` — the plan renders,
long-pressing a cue actually synthesises, Begin and End toggle the night, the three settings panels
work and the Music panel shows the confirmed playlist, and a shifted clock says so on screen.

Both layers earn their place: a screen can be perfect over a broken engine, and an engine perfect
behind a button that does nothing.

Still to write: a provider-switch journey (the Settings sub-panel does not exist yet), and anything
involving sign-in (the app has no Firebase SDK yet).

### Emulator wiring

Done, and gated on an explicit Gradle property rather than `BuildConfig.DEBUG` — a debug build on a
real phone must use production auth, or "it works on my desk" means nothing:

```sh
npm --prefix functions run serve                              # emulators
./gradlew :app:installDebug -PuseFirebaseEmulator=true        # app pointed at them
```

Two things this needed that are easy to lose an hour to:

- **Cleartext HTTP.** The emulators speak plain HTTP and Android has blocked that by default since
  API 28, so sign-in fails with *"Cleartext HTTP traffic to 10.0.2.2 not permitted"*. There is a
  network security config in the **debug source set only**, scoped to `10.0.2.2` / `localhost` /
  `127.0.0.1`. A release build cannot inherit it — the file does not exist there.
- **The Auth emulator cannot do Google sign-in.** It does not speak OAuth. So the emulator build
  offers "Sign in as test user" (a fixed email/password the emulator invents an account for) while
  the production build offers Google. Both are real implementations of `Accounts`.

A physical phone **cannot** reach the emulators on this machine — WSL2 is NAT'd and `adb reverse`
over wireless adb was tested and did not carry traffic. Journey tests therefore run on the Android
emulator, not the phone.

### Fixtures

Already built. `FUNCTIONS_EMULATOR` makes `synthesize` return a 2-second clip of real narration
(`packages/app-backend/src/fixture-audio.ts`) and `listVoices` return a fixed two-voice catalogue, for every
provider, with no outbound call. Verified: all three providers return 8,064 identical bytes and
`fixture: 1`, and nothing reaches Cloud TTS or ElevenLabs.

Real MP3 rather than silence on purpose — the app then exercises its actual decode and playback
path, so a broken player still fails the test. A fixed catalogue on purpose too: real voice lists
grow, and "the second voice" should mean the same thing next month.

### Pipeline

The intended habit — **commit on green unit tests, push only on green journey tests** — maps onto
two git hooks plus CI:

- `pre-commit`: `./gradlew :sky:test :app:testDebugUnitTest` — seconds, no device.
- `pre-push`: boot the Firebase emulator and Android emulator, run the journey suite. Minutes.
  Needs `--no-verify` to be a conscious escape hatch, not a habit.
- CI: the same two stages. `firebase emulators:exec` wraps the backend; the Android emulator step
  needs KVM, which GitHub's larger runners have.

The hooks are in `hooks/`, versioned rather than hidden in `.git/hooks`, and enabled with:

```sh
git config core.hooksPath hooks     # once per clone
```

`pre-commit` runs the engine, app and backend **unit** suites — 1.4 seconds, no device. `pre-push`
runs the backend **emulator** specs and the Android journeys — about 35 seconds, and it *refuses*
rather than skips when no device is attached, since "no journeys ran, pushed anyway" is the exact
failure the hook exists to prevent. `git push --no-verify` and `NIGHTSKY_SKIP_HOOKS=1` are the
deliberate escapes; CI sets the latter and runs the suites as its own steps.

## 8. Environment notes

Development is **VS Code remote into WSL2 Debian** — no Android Studio, deliberately. Toolchain is
WSL-native (`~/Android/Sdk`); do not point `sdk.dir` at the Windows-side SDK, whose `aapt2`/`d8` are
`.exe` files.

- **Devices:** `nsdev` picks between the emulator and phone (exports `ANDROID_SERIAL`, which Gradle
  reads too). `nsrun` builds, installs, launches and tails the log.
- **Wireless adb:** WSL2 is NAT'd, so `adb pair` cannot discover the phone by mDNS — pair by the
  literal `IP:port` the phone prints. The connection port changes whenever wireless debugging
  restarts.
- **Firebase emulators:** the Android emulator reaches them at `10.0.2.2` (both run inside WSL2), so
  the whole signed-in path can be developed offline. **A physical phone cannot** — nothing on the
  LAN can dial into WSL2, and `adb reverse` over wireless adb was tested and did not carry traffic.
  Develop against the Android emulator; test the phone against deployed functions.
- **Emulator needs KVM loaded by hand.** `/etc/wsl.conf` has a `[boot] command` that does it, because
  PID 1 is not systemd and `modules-load.d` is therefore never read.

### Spotify setup

`docs/spotify.md` is the full guide. The four things that cost an afternoon each:

1. The `.aar` ships **no POM**, so its dependencies must be declared by hand — Gson is one, and
   without it `ConnectionParams` dies with `NoClassDefFoundError`.
2. `SpotifyAppRemote.connect` builds a `Handler` and **must run on the main thread**.
3. `showAuthView` needs an **Activity**, not the application context.
4. Even then, Spotify launching its own consent screen is **`BAL_BLOCK`ed** on Android 15+, with no
   callback — so the UI hangs forever. The fix is the separate **Auth SDK**, whose Intent the app
   launches from its own Activity. It requires an intent-filter for the redirect URI and validates
   it eagerly inside its own `onCreate`, so a missing filter is a crash rather than a failed sign-in.

Register **both** package names in the Spotify dashboard (`com.pfooti.nightsky` and
`.debug`) plus the debug keystore SHA-1, which is per-machine:

```sh
keytool -list -v -keystore ~/.android/debug.keystore \
    -alias androiddebugkey -storepass android -keypass android | grep SHA1
```

<!-- Issue links. The tracker is the source of truth; see CLAUDE.md. -->
[issues]: https://github.com/ericeslinger/narrated_night_sky/issues
[6]: https://github.com/ericeslinger/narrated_night_sky/issues/6
[7]: https://github.com/ericeslinger/narrated_night_sky/issues/7
[8]: https://github.com/ericeslinger/narrated_night_sky/issues/8
[9]: https://github.com/ericeslinger/narrated_night_sky/issues/9
[10]: https://github.com/ericeslinger/narrated_night_sky/issues/10
[11]: https://github.com/ericeslinger/narrated_night_sky/issues/11
[12]: https://github.com/ericeslinger/narrated_night_sky/issues/12
[13]: https://github.com/ericeslinger/narrated_night_sky/issues/13
[14]: https://github.com/ericeslinger/narrated_night_sky/issues/14
[15]: https://github.com/ericeslinger/narrated_night_sky/issues/15
[19]: https://github.com/ericeslinger/narrated_night_sky/issues/19
[20]: https://github.com/ericeslinger/narrated_night_sky/issues/20
[21]: https://github.com/ericeslinger/narrated_night_sky/issues/21
[22]: https://github.com/ericeslinger/narrated_night_sky/issues/22
[25]: https://github.com/ericeslinger/narrated_night_sky/issues/25
[26]: https://github.com/ericeslinger/narrated_night_sky/issues/26
[27]: https://github.com/ericeslinger/narrated_night_sky/issues/27
[28]: https://github.com/ericeslinger/narrated_night_sky/issues/28
[29]: https://github.com/ericeslinger/narrated_night_sky/issues/29
[30]: https://github.com/ericeslinger/narrated_night_sky/issues/30
[31]: https://github.com/ericeslinger/narrated_night_sky/issues/31
