# The control plane

A plan, not an implementation. An admin console for the narration corpus, the voice mappings, TTS
experimentation, spend monitoring and AI-assisted scriptwriting.

Status: **draft for review.** Nothing here is built. Decisions that survive review move to
`PROGRESS.md` §2; this document stays as the plan.

---

## 1. What this is

One authenticated web app, reachable by a handful of named people, that owns everything about the
corpus that is currently a python script, a text editor, or nothing at all:

- **Write and edit scripts**, with versions, a publish gate and rollback.
- **Map voice clusters** (`fieldnote`, `far-country`, …) onto real provider voices, style prompts
  and pacing — the thing `PROGRESS.md` §2 says the server owns.
- **Audition synthesis**: one-off TTS with arbitrary parameters and a custom system prompt, saved
  to Cloud Storage, for deciding what a change actually sounds like.
- **Watch spend and abuse** per user.
- **Run the scriptwriting agents** and review what they produce.

### What it is not

Not a general admin panel for the Android app, not user support tooling, and not a place where a
change reaches a listener without a human pressing publish.

**It is also the highest-privilege surface in the system.** The phone app is deliberately unable to
ask for arbitrary speech (`PROGRESS.md` §2 — the app requests a script *id*, never text). The
audition feature in §7 breaks that rule on purpose, for admins only. That single endpoint is why
the authorization work in §4 comes before anything else worth having.

---

## 2. Conventions, borrowed from hubbub-club

Read as: this is how the code should look, taken from a repo that already works this way.

| Convention | What it means here |
|---|---|
| **npm workspaces monorepo** | `packages/*` with `schema`, `admin-functions`, `frontend`, `e2e` |
| **A shared `schema` package** | zod lives in exactly one place, built to `dist`, imported by both the Angular app and the functions. Types are never redeclared on one side |
| **Angular, standalone, zoneless** | v22, signals (`signal` / `computed` / `input` / `effect`), inline `template:`, new control flow (`@if` / `@for` / `@switch` / `@empty`). No zone.js, no NgModules |
| **Flat `src/app/`** | `thing.page.ts`, `thing.component.ts`, `thing.service.ts`, each with a co-located `.spec.ts`. No feature-folder nesting |
| **Firebase via InjectionTokens** | `provideFirebase()` returning tokens for app/auth/functions/firestore, emulator wiring behind `isDevMode()`, ports in one `emulator-ports.ts` |
| **A typed `BackendService`** | one class wrapping `httpsCallable`, request and response types imported from `schema` |
| **vitest everywhere** | frontend through `@angular/build:unit-test`, functions directly. Not Karma, not Jasmine |
| **`typecheck:spec` per package** | tests are typechecked separately via `tsconfig.spec.json` |
| **A `gate` script** | build + every test + every spec typecheck, one command, the thing CI runs |
| **Playwright journeys** | `workers: 1`, `fullyParallel: false`, **no `webServer` block** — a shell script owns emulator startup and teardown. Fixed personas with hardcoded uids so journeys can navigate directly |
| **Doc comments cite the plan** | hubbub's components carry `§15.7-3`-style references to DESIGN.md. Same here, against this file |

One thing not borrowed: hubbub is on Postgres via Data Connect. We are on Firestore, so its
`fakeClient` SQL harness does not transfer. The emulator-based specs already in `functions/` are the
model instead.

---

## 3. Layout

```
frontend/            ← this plan
packages/
  schema/            @nightsky/schema — zod + shared types
  admin-functions/   @nightsky/admin-functions — a second Firebase codebase
  frontend/          @nightsky/console — the Angular app
  e2e/               @nightsky/e2e — Playwright journeys
functions/           unchanged: the phone app's callables
```

A wrinkle worth deciding early: this repo is a Gradle build at the root (`app`, `sky`,
`astronomy`) with `functions/` bolted on. Adding an npm workspace root means a `package.json` at
the top level next to `settings.gradle.kts`. That works, but it means `npm test` at the root and
`./gradlew test` at the root mean different things. See §12.

### A separate functions codebase — yes, and here is why

`firebase.json` already uses the array form with `codebase: "default"`, so a second entry costs
nothing structurally:

```jsonc
"functions": [
  { "source": "functions",                 "codebase": "default" },
  { "source": "packages/admin-functions",  "codebase": "admin" }
]
```

The reasons it is worth doing, in order of how much they matter:

1. **Separate service accounts.** The admin functions need Cloud Storage write, Vertex/Anthropic
   access and Firestore write. The app's `synthesize` needs none of those. One codebase means one
   runtime identity with the union of both, which quietly widens what a bug in `synthesize` can do.
2. **Separate deploy cadence.** Console work should not redeploy the endpoint that sleeping people
   depend on.
3. **Separate App Check posture.** `ENFORCE_APP_CHECK` is off with a written trigger
   (`PROGRESS.md` §2). Turning it on for the phone app should not require solving reCAPTCHA for a
   browser console, and vice versa.
4. **Separate min-instances.** The console can be cold. `synthesize` at 2am should not be.

**The predeploy trap carries over.** `PROGRESS.md` §4 records that the predeploy hook must invoke
`tsc` directly rather than through `npm run build`, because `firebase deploy` runs npm scripts
through dash and it dies with `/bin/sh: 0: Illegal option --`. New codebase, same trap, and it will
cost the same confusing hour if it is not written into the config from the start.

---

## 4. Authorization — build this first

The console is worth building only if the lock works. So the lock is phase one, with its tests,
before there is anything behind it.

### The grant

- **Enforcement** is a Firebase Auth **custom claim**: `admin: true`, plus a `roles: string[]` for
  later granularity.
- **The record** is `adminGrants/{uid}`: who, granted by whom, when, why. Firestore, admin-readable.
- One callable, `setAdminGrant`, writes both. Nothing else ever sets the claim.

Sign-ups are already disabled in this project (`PROGRESS.md` §2), so an admin account is a
pre-created Google account like any other. That is consistent, and it means there is no self-signup
path to defend.

### Three things about custom claims that bite

1. **Bootstrap.** Nobody can grant themselves the first claim. The first admin must be set
   out-of-band with the Admin SDK — a small script in `tools/`, run once, documented. This is the
   same shape as the existing "sign in once *before* disabling sign-ups, or you lock yourself out
   of your own project" note, and it deserves the same warning.
2. **Revocation is not instant.** A claim lives in the ID token and does not change until the token
   refreshes — up to an hour. For a tool whose job includes responding to abuse, "you are locked
   out within the hour" is not good enough. So `setAdminGrant` on revoke also calls
   `revokeRefreshTokens(uid)`, and write-path callables re-read `adminGrants/{uid}` rather than
   trusting the claim alone. Reads may trust the claim; writes verify.
3. **The claim is in a token the browser holds.** It is not a secret. It gates the server, and the
   UI merely reflects it.

### Three layers, and which ones are actually load-bearing

| Layer | Enforces | Tested by |
|---|---|---|
| Firestore rules | non-admins cannot read admin collections; **no client writes anything** | rules tests (§9) |
| Callable guards | every admin callable checks the claim *before* looking at the payload | boundary spec (§9) |
| Angular route guard | a non-admin sees a locked screen instead of a broken page | journey test |

Only the first two are security. The third is manners. The tests should say so.

### Reads direct, writes through callables

The console reads Firestore directly — gated by rules on the claim — so lists stay live without a
pass-through callable per view. Every mutation goes through an admin callable that validates with
zod and writes with the Admin SDK.

This keeps the current `firestore.rules` posture nearly intact. Today it denies everything to
everyone. It becomes: deny everything to everyone **except** admin reads on admin collections.
Client writes stay at `if false`, permanently, for every collection.

---

## 5. The data model

### Scripts and versions

Versions are separate documents, as sketched. A head doc plus an immutable version subcollection:

```
scripts/{scriptId}
  objectId, mode, kind, tags[], title, language
  publishedVersionId, draftVersionId, latestVersion (int)
  revision (int)                    ← the app-facing cache key component
  createdAt/By, updatedAt/By

scripts/{scriptId}/versions/{versionId}
  text, version (int), prevVersionId
  authorKind: 'human' | 'agent', agentRunId?, model?, promptVersion?
  createdAt/By, notes
```

**Why a subcollection rather than an array on the head doc:** a Firestore document has a 1 MiB
ceiling and a 20,000 index-entry limit. A script accumulating versions in an array works fine until
it silently does not. A subcollection has no such bound and keeps list queries cheap.

**Version documents are immutable.** An edit creates a new version and moves the head pointer. This
is what makes rollback trivial and audit honest.

**On `nextVersionId`:** the sketch asks for pointers in both directions. Backwards is free — written
once at creation, never touched again. Forwards is not: setting `nextVersionId` on version N when
N+1 is created means writing to a document we just called immutable, and it can go stale in ways an
ordered query never can. Since `version` is a monotonic integer, "next" is
`orderBy('version').startAfter(n).limit(1)`. **Recommendation: keep `prevVersionId`, drop
`nextVersionId`.** Open question in §12 if you want both anyway.

### The revision trap — the most important paragraph here

The phone caches synthesised audio under `scriptId | revision | renderSignature`
(`PROGRESS.md` §2). Therefore:

> `revision` means **the words changed**. It does not mean the document changed.

Publish a new version, bump `revision`, and every device re-synthesises the new text. Fix a typo in
the `title`, or add a tag, and `revision` must **not** move — otherwise every device on earth
re-bills the whole corpus for a metadata edit. Getting this backwards is expensive in one direction
and silently wrong in the other, and neither failure is visible from the console.

The publish callable owns this. Nothing else may write `revision`.

### Draft, publish, rollback

`listScripts` must only ever see published versions. The app is read by sleeping people; an
uncommitted sentence must not reach them.

- Editing writes a draft version and moves `draftVersionId`. The app sees nothing.
- Publishing sets `publishedVersionId`, bumps `revision`, writes an audit entry.
- Rollback sets `publishedVersionId` to an earlier version and bumps `revision` again. It is a
  publish, not an undo — the corpus moves forward even when the words move back.

### Voice clusters

```
voiceClusters/{clusterId}       // 'fieldnote' | 'deep-field' | 'far-country' | 'close'
  label, description
  provider, voiceName, stylePresetId | promptText
  speakingRate?, updatedAt/By
```

The console edits these; `synthesize` resolves cluster → parameters. The render signature is
computed from the **resolved** values, never the cluster name — already booked in `PROGRESS.md` §2,
and it is what makes a remapping invalidate cache correctly instead of serving the old voice off
disk forever.

The console should show, before saving, roughly how many cached clips a remap will orphan. Changing
`far-country` is a decision with a bill attached and the UI should say so.

### Spend

```
usage/{uid}/months/{YYYY-MM}
  characters, requests, estimatedCostUsd, byProvider{}
  updatedAt
```

Incremented transactionally inside `synthesize`. **This does not exist yet** — per-user metering is
`PROGRESS.md` §3 launch blocker 5. The console cannot display spend that nobody records. See §12.

### Audit log

```
auditLog/{entryId}
  actorUid, action, target, before?, after?, at
```

Append-only, admin-read, never client-write. Every publish, rollback, grant change, cluster remap
and audition. Without it, "who changed this and when" is unanswerable, and an admin console with
publish power and no audit trail is the kind of thing you regret exactly once.

---

## 6. Zod, and the security-rules question

The shared `schema` package is the single definition of every document and every callable payload.
Both ends import it; neither redeclares it.

**On generating `.rules` from zod:** worth being blunt about what is possible. Rules are a separate
language with no JavaScript runtime, so zod cannot execute there — any such tool is a *code
generator*, and it can only emit what rules can express: required keys, primitive types, string
length bounds, enum membership, field immutability. Refinements, cross-field logic and anything
async do not survive the translation.

Which leads somewhere useful: **under §4, no client writes to Firestore at all.** Every mutation
goes through a callable that validates with zod at the door. If nothing client-side can write, there
is no write path for generated rules to protect, and the generator is solving a problem we chose not
to have.

**Recommendation: skip rules generation.** Write `firestore.rules` by hand — it stays about fifteen
lines, all of the form "admins read this, nobody writes anything" — and put the effort into the
boundary spec, which tests the door that actually exists. Revisit only if a collection ever needs
direct client writes. Flagged in §12 because it is a deliberate reversal of the sketch.

---

## 7. Features

### 7.1 Scripts — CRUD, search, and the checks

- List: title, object, mode, kind, tags, published state, updated-at, version count. Filter by mode
  and tag, sort by any column.
- **Full-text search across the whole body.** Firestore has no native full-text search. The corpus
  is 26 scripts / ~26k characters today and plausibly a few thousand at maturity, so the right
  answer is to load published text into memory and filter client-side — instant, free, no index to
  keep, no second vendor. Revisit above roughly 5k scripts or 20 MB. Explicitly **not** reaching for
  Algolia or Typesense for a corpus that fits in a browser tab.
- Editor: monospace body, front-matter fields as real form controls, character count and an
  estimated synthesis cost per voice.
- **Diff between any two versions.** Essential once agents are writing drafts — reviewing an AI
  rewrite without a diff is not reviewing.
- Publish, rollback, and a visible published-vs-draft state on every row.

### 7.2 Corpus health — replacing `render_tts.py --dry-run`

Narration is wired by front matter, not filename: a script plays only if its `id` matches a
`SkyObject.id` in `SkyCatalog`, and renaming a catalog id orphans scripts silently. Today
`python tools/render_tts.py --dry-run` is the only check that this still holds.

The console should own it, as a standing panel rather than a command someone remembers to run:

- **Orphaned scripts** — `objectId` not present in the catalog.
- **Silent objects** — catalog objects with no `sleep`-mode script. Sleep is the default mode and
  `mode` is a hard filter, so an object without one is never heard by anyone. This is the failure
  that looks like nothing at all.
- **Unpublished drafts older than N days.**
- Coverage by mode, kind and register.

This needs the catalog, which lives in Kotlin. Add a `:sky` task that exports `SkyCatalog` to JSON
(`./gradlew :sky:exportCatalog`) and publish it alongside the console. Small task, unlocks the whole
panel, and it gives the AI harness in §7.5 something to fact-check against.

### 7.3 Voice cluster mapping

Edit the four clusters. Show current mapping, edit provider/voice/style/pace, preview inline via
§7.4, and show the cache-orphan estimate before saving. Diff and history on the same versioning
idea as scripts, because "what did `far-country` sound like last month" is a question that will get
asked.

### 7.4 Audition — the sharp one

`previewSynthesis({ scriptId? | rawText?, voiceParams, systemPrompt? })` → mp3 into
`previews/{uid}/{previewId}.mp3`, returns a signed URL and the fully resolved parameters.

This is the only endpoint in the system that will speak arbitrary text with arbitrary instructions.
That is the point of it, and it is why:

- It lives in the admin codebase, behind the admin claim, and is never reachable by the app's
  service account.
- It has a **per-admin daily character cap**, enforced server-side and separate from user quota.
- Storage rules restrict `previews/{uid}/**` to that uid plus admins.
- A lifecycle rule deletes previews after 30 days. Auditions are for listening to, not for keeping.
- Every call writes an audit entry with the resolved parameters, so an expensive afternoon is
  explicable afterwards.

Also worth having: **bulk audition** — the same script through every cluster, or one cluster across
ten scripts, rendered into a comparison page. That is what the listening test that settled
Gemini-vs-Chirp actually needed, and it was done by hand.

### 7.5 The scriptwriting harness

A pipeline producing **draft versions only**. Nothing an agent writes reaches a listener without a
human pressing publish.

```
researcher → writer → fact-checker → proofreader → ┬→ tone-shifter (eyes open)
                                                   └→ tone-shifter (eyes closed)
```

- **Provider-agnostic** behind an interface, mirroring `functions/src/providers.ts`. Claude or
  Gemini selectable per run. The interface is the point; which model wins is a listening decision
  like the TTS one was.
- **The fact-checker is not optional and is not the proofreader.** The product's entire claim is
  that a cue is true. A proofreader catches grammar; it will happily pass "seventy-three light
  years" being wrong by a factor of ten. Give this stage the catalog row for the object (§7.2) and
  require every numeric claim to be either verified against it or flagged for human check.
- **Tone-shifting last, from one researched body.** This is already the direction in
  `PROGRESS.md` §3 — the same content rendered into registers — and it means research cost is paid
  once per object rather than once per script.
- **Runs are jobs, not requests.** Six agent stages will outlast any sensible client timeout, and a
  browser should not hold a connection for minutes. So: `startScriptRun` creates
  `agentRuns/{runId}` and returns immediately; a worker (Cloud Tasks, or a Firestore trigger on the
  run doc) executes stages and updates status; the console subscribes to the doc and shows live
  progress. Anything else will work in testing and time out in use.
- The run doc records model, prompt version, token spend and every intermediate output — so a good
  script can be traced back to what produced it, and a bad batch can be found by its run.
- **Agent prompts live in the repo**, versioned in git, because they are code. Style presets stay
  in Firestore, because they are tuning. That line is worth holding.

This satisfies the requirement already written into `PROGRESS.md` §3: *"a script document should be
able to carry its type and its provenance, not just its words."*

### 7.6 Spend and abuse

Per-user table: characters, requests, estimated cost, this month and last. Sparkline per user.

Signals worth surfacing, given that requests are bounded to (existing script × validated voice) so
the exposure is spend and enumeration rather than content:

| Signal | Why it matters |
|---|---|
| characters/day per user | the actual bill |
| requests/hour | automation, not a person sleeping |
| distinct scripts touched / corpus size | approaching 1.0 is someone pulling the whole corpus |
| repeated failed auth per uid | credential stuffing against a known small account set |
| admin audition spend | the unmetered faucet in §7.4, watched like everything else |

### 7.7 Logging and crash reporting

Link out; do not rebuild. But be precise about what is where, because there is no single pane:

- **Crashlytics** covers the Android app. Its own console. A link.
- **Cloud Logging** covers both functions codebases. A link, pre-filtered per codebase.
- The **Angular console itself** is neither. It needs its own error reporting —
  `provideBrowserGlobalErrorListeners()` plus a callable that writes to Cloud Logging is enough.

---

## 8. Build order

Deliberately not feature-first. The lock, then the thing worth locking.

| Phase | Contents | Done when |
|---|---|---|
| **1** | Workspace, `schema`, auth + claims + bootstrap script, admin codebase skeleton, hosting, one read-only page | A non-admin cannot reach a route or invoke a callable, and tests prove it |
| **2** | Scripts CRUD, versioning, publish/rollback, search, diff, corpus health | The python dry-run check is retired |
| **3** | Voice clusters, audition, bulk audition | The next listening test is run from the console, not by hand |
| **4** | Metering (in `functions/`, a launch blocker anyway), then spend + abuse | Per-user spend is visible before launch, not after |
| **5** | Scriptwriting harness | An agent-written draft reaches review |

---

## 9. Testing

Following hubbub's shape, with one addition.

**`schema`** — vitest. Every zod schema accepts a known-good document and rejects each way it can be
malformed.

**`admin-functions`** — vitest units, plus emulator specs in the existing style, plus the important
one:

> **`boundary.spec.ts`** — table-driven over the entire callable surface. hubbub asserts two things
> per callable (anonymous → `unauthenticated`; garbage payload → `invalid-argument`, proving auth is
> checked before the payload is even read). We need **three**, because we have a role:
>
> 1. anonymous → `unauthenticated`
> 2. signed in, no admin claim → `permission-denied`
> 3. admin, garbage payload → `invalid-argument`
>
> And, exactly as hubbub does it, an assertion that **the table is the export set** — comparing
> against `Object.keys(adminFunctions)` with an explicit allowlist for anything non-callable. That
> line is what makes the guarantee durable: a new admin callable fails the suite until someone
> writes down what it does when a stranger calls it.

**Rules tests** — `@firebase/rules-unit-testing`: non-admin read denied, admin read allowed, client
write denied on every collection including as an admin.

**`frontend`** — vitest through `@angular/build:unit-test`. TestBed, stub services holding signals,
`fixture.componentRef.setInput`, `whenStable()` + `detectChanges()`.

**`e2e`** — Playwright, `workers: 1`, no `webServer` block, a shell script owning emulator startup.
Personas with fixed uids: `ADMIN`, and **`INTRUDER` — signed in, no grant.** The intruder journey is
the one that matters:

- every admin route redirects to a locked screen
- a callable invoked **directly from the browser context**, bypassing the UI entirely, returns
  `permission-denied`
- a direct Firestore read from the browser is denied

That last pair is the requirement stated plainly: not just that the UI hides things, but that
there is nothing to reach.

Plus a `gate` script — build, all tests, all spec typechecks — and CI that runs it.

---

## 10. Deployment

- Hosting: a dedicated site (`narrated-night-sky-admin`), SPA rewrites, deployed from CI.
- Firebase Hosting has **no IP allowlist**. The bundle is public; the lock is server-side. Nothing
  secret may be in the JS, and the console must be safe to have indexed.
- Functions: the `admin` codebase, deployed separately, with its own service account.
- Emulator development works the same way it already does for the phone app (`10.0.2.2` note in
  `PROGRESS.md` §8 is Android-specific; a browser on the same machine just uses `localhost`).

---

## 11. Things not in the sketch that I think you need

Ordered by what hurts most if skipped.

1. **A publish gate.** The sketch says CRUD. CRUD on a live corpus means a half-written sentence
   reaches someone asleep. Draft/publish/rollback is §5.
2. **Audit log.** Publish power with no record of who used it.
3. **The `revision` semantics.** Bump it wrongly in either direction and you either re-bill the
   whole corpus or serve stale audio forever. §5.
4. **Corpus health checks.** The silent-object case — a catalog object with no `sleep` script is
   never heard by anyone, and nothing anywhere currently says so. §7.2.
5. **Catalog export from `:sky`.** Needed by health checks and by the fact-checker. Small, blocking
   both.
6. **A cap on audition spend.** §7.4 is an unmetered TTS faucet held by a human who is
   experimenting, which is exactly when nobody is watching the meter.
7. **Metering has to exist first.** §7.6 displays data that nothing currently writes.
8. **Bootstrap and revocation.** The first grant, and making the last one stick within the hour. §4.
9. **`language` is required everywhere** in the existing callables. The console must treat it as a
   real field from the start, even while only `en-US` exists, or retrofitting it means touching
   every document.
10. **Cost estimate before synthesis.** The seed tool already counts characters; showing the bill
    before pressing the button is nearly free.
11. **A "what changed for phones" view.** After a publish, which devices will re-synthesise what.
    Makes the revision rule visible instead of theoretical.

---

## 12. Open questions

**The big one — where does script text live?**
`content/scripts/` plus `tools/seed_scripts.py` currently authors the corpus in git. If the console
edits Firestore, there are two sources of truth and they will diverge within a week. Three ways out:

- **Firestore becomes SoT.** `seed_scripts.py` becomes import-only, run once. Git keeps history of
  everything except the words. Simplest, and it is what an admin console implies.
- **Git stays SoT.** The console is read-only for text and edits go through PRs. Safest, keeps
  review, but it makes the editor and the whole AI harness pointless.
- **Firestore is SoT with an export job** writing published versions back to `content/scripts/` on a
  schedule, so git holds a readable mirror. Best of both, one more moving part.

My recommendation is the third, but it is a real decision and everything in §5 assumes an answer.

**Others:**

- **`nextVersionId`** — keep the forward pointer, or derive it from ordered `version` (§5)?
- **Rules generation from zod** — the recommendation in §6 is to skip it entirely because nothing
  client-side writes. Agree, or is direct client write wanted somewhere?
- **Does audition spend count against the same budget** as production synthesis, or its own line?
- **Which model writes the scripts by default**, and do we run both and diff?
- **`frontend/` as a directory name** — `app/` is also a frontend, and this will be four npm
  packages rather than one. `console/` may age better. Cheap to change now, annoying later.
- **npm workspace root next to the Gradle root** (§3) — acceptable, or should the whole thing live
  under one subdirectory so `npm` and `gradle` never share a working directory?
- **How many admins, realistically?** If the answer stays "one or two", `roles[]` is speculative and
  a single boolean claim is the whole model.
