# Working in this repo

**Read the open GitHub issues first** — they are the plan (see below). Then `PROGRESS.md` for why
the work is wanted and what has already been decided; this file is conventions and traps.

Read `docs/architecture.md` before changing anything in `:sky` — the planner samples rather than
searches, and that choice is load-bearing.

## Where the work is tracked

**GitHub issues are the source of truth for what to do** (`ericeslinger/strange-seas`,
migrated 2026-08-29). `PROGRESS.md` and `frontend/PLAN.md` keep the *reasoning* — the decisions, the
arguments, the record of what was built and what it cost. Read an issue to know the task; read the
docs it points at to know why it is shaped that way.

Start a session by reading the tracker, not a todo list in a document:

```sh
gh issue list --label next             # what is actually next, a handful
gh issue list --label launch-blocker   # everything above the launch line
gh issue list --label chunk:corpus     # one chunk of work, start to finish
gh issue view 14
```

In a cloud session there is no `gh` — the GitHub MCP tools (`list_issues`, `issue_read`,
`issue_write`) do the same thing and need no login.

### The labels, and what each axis is for

| axis | labels | how to read it |
| --- | --- | --- |
| **now** | `next` | the handful being worked *now*, in agreed order. Keep it under ~5 — a `next` list of twenty is a backlog with a different name. |
| **when** | `launch-blocker`, `post-launch` | above or below the launch line. Unlabelled means "wanted, not blocking". |
| **chunk** | `chunk:voice`, `chunk:corpus`, `chunk:render`, `chunk:money`, `chunk:ship` | a sitting's worth of related work — see below. |
| **area** | `engine`, `app`, `backend`, `console`, `content`, `testing`, `ops`, `research`, `design`, `business`, `question` | where the change lands, and therefore which gate has to pass. |

The chunks, and why they are cut this way:

- **`chunk:voice`** — audio tags, the voice/direction pairs, generation settings. Everything that
  decides *how a script is written and said*. It comes first because retrofitting any of it onto a
  finished corpus is a second pass over every script.
- **`chunk:corpus`** — publish the fixtures, write tier 1+2, then differentiate. The content itself.
- **`chunk:render`** — pre-render, the durable store, the reaper. Turning text into audio that
  already exists when a sleeper asks for it.
- **`chunk:money`** — metering ceilings, the spend cap, the subscription. One argument, three
  issues.
- **`chunk:ship`** — the rest of the launch line: cozy audio, the test re-audit, the Tonight
  decision, Spotify's approval, credential cleanup.

Post-launch issues carry no chunk; `post-launch` is their chunk.

### Rules

- **New work is an issue, not a bullet in a doc.** If it needs a paragraph of reasoning, the
  paragraph goes in `PROGRESS.md` (§2 for a decision, §3 for a roadmap argument) and the issue links
  to it. An issue body is the task; the doc is the argument.
- **Close the issue in the commit that finishes it** — `Closes #14` in the message — and if the work
  changed a decision, write the decision into `PROGRESS.md` §2 or `frontend/PLAN.md` §3 in the same
  commit. A closed issue with no surviving reasoning is how this project would forget why something
  is the way it is.
- **Findings go on the issue, not in a session note.** The N9 poison run and the N16 voice sweep are
  the shape to copy: the numbers, the arm that surprised you, and what it disqualified.
- **Do not re-open a doc's N-numbering.** N1–N17 are history; the tracker numbers things now.
- **Milestones are unused** — chunks are labels because a cloud session can create a label and
  cannot create a milestone. If you want the progress bars, make the milestones by hand once and
  they can be assigned from here afterwards.

## Build and test

```sh
./gradlew :sky:test          # fast, no Android SDK needed — run this for any engine change
./gradlew :app:assembleDebug # needs ANDROID_HOME with platform 37
./gradlew :sky:previewNights -Pnights=14   # eyeball the scheduler's output
npm run gate                 # the console/functions side: build + every test + spec typecheck
                             # + isolated functions packaging dry-run (scripts/deploy-functions.sh --dry-run).
                             # There is no CI in Actions (deploy-only workflow on main, .github/workflows/deploy.yml)
                             # — run this before committing any change under packages/.
npm run e2e                  # Playwright journeys; owns its own emulators on separate ports
```

`:sky` is deliberately Android-free. Keep it that way: anything that needs a `Context` belongs in
`:app`.

**`:app` is unparked** (2026-08-19): the journeys pass on the `nightsky` AVD and gate pushes
again (`APP_PARKED=0` in `hooks/pre-push`). If the AVD won't boot, `/dev/kvm` is usually the
reason — after a Windows restart run `sudo modprobe kvm_intel && sudo chmod 666 /dev/kvm`.

## PRs, review and merging

The same loop as Eric's other projects (2026-12-13, ported from mossgoblin). There is still no CI:
the coding agent runs the gates, a review agent reads the PR, and the coding agent merges. Merging
to `main` triggers the deploy-only workflow (`.github/workflows/deploy.yml` → `scripts/deploy.sh`),
which deploys rules, both Functions codebases, and Hosting once `vars.FIREBASE_PROJECT_ID` and
`secrets.FIREBASE_SERVICE_ACCOUNT` are set.

Which gates a change needs depends on where it lands:

| the diff touches | must be green on the PR's head |
| --- | --- |
| `packages/`, `firestore.rules`, `storage.rules`, `firebase*.json` | `npm run gate`, `npm run test:emulator` and `npm run e2e` |
| `sky/`, `astronomy/`, the root Gradle files, `gradle/`, `buildSrc/` | `./gradlew :sky:test` |
| `app/` | `./gradlew :app:assembleDebug` and the Android journeys (`hooks/pre-push`, needs the `nightsky` AVD) |
| `content/` scripts | `python tools/render_tts.py --dry-run` |
| prose only (`*.md` outside `content/`, comments) | nothing |
| anything else (`tools/`, `scripts/`, `hooks/`, `.claude/`, `.github/`) | no fixed gate: run the thing you changed and say in the PR body what you ran |

Rows add up: a diff that touches two of them needs both sets. A catalog change in `sky/` also
regenerates `packages/schema/src/catalog.json`, which is a `packages/` change and brings that row
with it. A build-script change that reaches `:app` brings the `app/` row.

1. **Branch and gate.** Work on a branch; the gates for what you touched are green before each
   commit.
2. **Open the PR** once they are all green, `npm run e2e` included. The body states which gates
   ran, their results, and the head sha they ran on.
3. **Spawn the review agent** (`.claude/agents/pr-review.md`) with the PR number and wait for its
   summary comment.
4. **Answer every comment.** Fix and push, or reply why not. Re-run the gates after any push, then
   ask the same agent to re-review.
5. **Merge** with a merge commit only when all hold: the latest summary says approved; every
   comment is answered; the gates are green on the exact head after the last push; and main has not
   moved since. If main moved, merge it in and go back to 4.
6. **Delete the merged branch** on origin and locally, then **start fresh from main** for the next
   change. Never stack new work on a merged branch, and never delete a branch with unmerged
   commits.

**The coding agent merges; nothing waits for Eric's approval ahead of time (Eric, 2026-12-13).**
Every PR that meets step 5 is merged by the agent that wrote it. What his reading it first would
have protected is kept another way: at the merge, the agent leaves a comment on the PR saying in
plain words what changed and what is worth reading afterwards — always when the reviewer's summary
has a `For Eric to read:` line.

Two things still stop and ask, with the reason:

- **A gate that cannot run where the session is.** A cloud session has no Android emulator, so a PR
  touching `app/` cannot meet step 5 from there. Leave it open, say so, and let a machine with the
  AVD finish it. Do not merge on "the journeys would probably pass", and do not narrow the diff's
  description to dodge the row in the table.
- **A decision that is his** — a product choice, a setup step only he can do, a change judged too
  risky to ship unseen.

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
- **Functions packages (`packages/admin-functions`, `packages/app-backend`) declare no `devDependencies`.**
  Cloud Build runs `npm install --omit=dev` against each functions manifest and can crash resolving
  devDependency peers (`reading 'edgesOut'`). Keep build and test tools in the root `package.json`;
  `scripts/deploy-functions.sh --dry-run` (in `npm run gate`) enforces this.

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
