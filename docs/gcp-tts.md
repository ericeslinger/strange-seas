# Google Cloud TTS setup

The app synthesises narration on the device at run time, so you can change voice, accent and pace
from the settings screen and hear the difference on the next cue. This is what you have to set up
once to make that work.

Budget about ten minutes.

## 1. Project and API

1. Go to the [Cloud console](https://console.cloud.google.com/) and create a project (or reuse one).
   Note the project id.
2. Enable billing on it. Chirp 3 will not run on a project without a billing account attached even
   though you will almost certainly stay inside the free tier.
3. Enable the API:
   ```sh
   gcloud config set project YOUR_PROJECT_ID
   gcloud services enable texttospeech.googleapis.com
   ```
   Or click *Enable* on the [Cloud Text-to-Speech API](https://console.cloud.google.com/apis/library/texttospeech.googleapis.com)
   page.

## 2. Credentials — pick one

The app supports two mechanisms and picks whichever it finds, preferring the service account.

### Option A — service account (recommended, and the documented path)

Google's Text-to-Speech docs describe OAuth via a service account and do not mention API keys, so
this is the one guaranteed to keep working.

```sh
gcloud iam service-accounts create nightsky-tts \
  --display-name="Narrated Night Sky TTS"

gcloud iam service-accounts keys create \
  app/src/main/assets/gcp-tts-service-account.json \
  --iam-account="nightsky-tts@YOUR_PROJECT_ID.iam.gserviceaccount.com"
```

That second command writes the key straight to where the app looks for it. It is git-ignored.

#### About the role binding

**There is no Text-to-Speech-specific predefined role.** `roles/texttospeech.user` does not exist —
granting it fails with *"Role roles/texttospeech.user is not supported for this resource"*. Google
publishes an IAM roles reference page for Speech-to-Text but none for Text-to-Speech, and the role
some consoles call *Cloud Text-to-Speech API User* is not reliably grantable.

**In practice no role binding is needed at all.** Text-to-Speech is one of the flat ML APIs: a
service account that belongs to a project where the API is enabled can call it, with no policy
binding of any kind. Confirmed on a fresh project — account created, key downloaded, first call
succeeded.

So create the account, download the key, and check:

```sh
python tools/check_tts_credentials.py
```

That should just work. If your organisation applies stricter policies and it comes back with a
permission error, add the ability to consume services in the project, which is what these APIs
actually check:

```sh
gcloud projects add-iam-policy-binding YOUR_PROJECT_ID \
  --member="serviceAccount:nightsky-tts@YOUR_PROJECT_ID.iam.gserviceaccount.com" \
  --role="roles/serviceusage.serviceUsageConsumer"
```

To see exactly what your project will accept:

```sh
gcloud iam list-grantable-roles \
  //cloudresourcemanager.googleapis.com/projects/YOUR_PROJECT_ID \
  --filter="name~speech OR name~serviceusage"
```

For a personal prototype, `roles/editor` is a perfectly reasonable blunt instrument if the narrower
grant turns out not to be enough.

### Option B — API key (one line, less certain)

Simpler, and there is no private key sitting in the APK — but note that Cloud Text-to-Speech's own
auth documentation only covers OAuth, so API-key support is undocumented. If it stops working, use
Option A.

1. **APIs & Services → Credentials → Create credentials → API key.**
2. **Restrict the key** — this matters, because the key ends up inside an APK:
   - *API restrictions*: Cloud Text-to-Speech API only.
   - *Application restrictions*: Android apps, package `com.eslinger.nightsky.debug` (debug builds
     get the `.debug` suffix) plus your signing certificate's SHA-1.
3. Put it in `local.properties` at the repo root:
   ```properties
   gcp.tts.apiKey=AIzaSy...
   ```

`local.properties` is git-ignored and the key reaches the app through `BuildConfig`.

## 3. Check it, before building anything

```sh
python tools/check_tts_credentials.py
```

It resolves credentials exactly the way the app does, mints a token by the same JWT flow, lists the
Chirp 3 voices, synthesises a phrase, and writes `build/tts-check.mp3`. When something fails it
prints the specific fix — API not enabled, billing off, missing permission, over-restricted API key
— rather than the raw Google error.

Then build, install, and open **Settings**. If credentials resolved you get populated *Accent* and
*Voice* pickers (fetched live from the API) and a **Hear it** button that synthesises a sample line.
If they didn't, the screen says so rather than failing quietly at 2am.

## What it costs

Chirp 3: HD is billed per character. The scripts run about 1,000 characters each, and the app caches
every rendered clip keyed on the text *and* the voice settings, so a given script in a given voice
is paid for once ever.

| | |
| :--- | :--- |
| One narration (~1,000 chars) | ~$0.03 at Chirp 3 HD rates |
| A full night, 10 cues, first time | ~$0.30 |
| The same night again, any night after | $0.00 — served from cache |
| Free tier | 1M characters/month on Chirp 3 — roughly 1,000 narrations |

Changing voice, accent or speed invalidates the cache for everything, because the cache key includes
them. That is the point — it is what lets you A/B two voices on the same script — but it does mean a
night after a voice change costs another ~$0.30. Still inside the free tier several times over.

Set a billing budget alert anyway if you plan to leave it running.

## What you can tune, and what the API allows

From the settings screen:

- **Accent** — every English locale the API reports: `en-US`, `en-GB`, `en-AU`, `en-IN` and any
  others Google adds. The list is fetched, not hardcoded.
- **Voice** — every voice for that locale, Chirp 3 first, grouped by model family so `Chirp3-HD` is
  visibly distinct from `Neural2`, `Studio`, `Wavenet` and `Standard`.
- **Reading speed** — 0.25× to 2.0×, which is the range the API accepts. Default is 0.9×, a little
  under natural pace.

Deliberately not exposed:

- **Pitch.** The Chirp voices ignore it, so a slider that did nothing would just be a lie.
- **SSML.** Supported for synchronous requests, but the scripts are plain prose and Chirp 3 has its
  own simpler markup (`[pause]`, `[pause long]`) that can go straight into a script file if a beat
  is needed.

## Notes

- **Latency.** Synthesis takes a couple of seconds. The session controller renders each cue while the
  *previous* one is still waiting, so by the time a cue fires its audio is almost always cached. A
  cold first cue may take a moment.
- **Streaming.** Cloud TTS does have a bidirectional streaming endpoint, but it exists for
  conversational latency. Narration cues are known minutes ahead, so prefetching a complete file is
  simpler and gives better audio (streaming requests can't return MP3).
- **Failures are not fatal.** A failed synthesis costs one narration; the session carries on and the
  error surfaces in the UI rather than vanishing into logcat.
