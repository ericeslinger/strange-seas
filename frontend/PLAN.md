# The control plane — execution plan and handoff

The admin console for the narration corpus: scripts, voice clusters, audition,
spend, and the scriptwriting harness. This file is the **live handoff document**
— if a session resets, read this top to bottom and you can continue. The design
rationale survives below (§4–§10); the state of the work is §1; anything Eric
still needs to decide is §11.

Working branch: `claude/admin-console`. Commit on green gate at each milestone.

How to verify the current state at any time:

```sh
npm run gate          # at the repo root: build + every test + every spec typecheck
npm run e2e           # Playwright journeys (owns its own emulators; see §9)
```

---

## 1. Live status ledger

Update this table (and the notes under it) in the same commit as the work. It is
the handoff.

| #   | Milestone                                                                                  | State    |
| --- | ------------------------------------------------------------------------------------------ | -------- |
| M0  | This document; branch created                                                              | **done** |
| M1  | npm workspace root + `@nightsky/schema` (zod, tests, gate green)                           | **done** |
| M2  | `@nightsky/admin-functions`: auth, `setAdminGrant`, boundary spec, rules, bootstrap script | **done** |
| M3  | `@nightsky/console` skeleton: sign-in, admin guard, shell, read-only scripts list          | **done** |
| M4  | `@nightsky/e2e`: emulator script, ADMIN + INTRUDER personas, intruder journey              | **done** |
| M5  | Script versioning data model + callables + corpus migration tool                           | **done** |
| M6  | Console scripts UI: list/filter/search, editor, versions, diff, publish/rollback           | **done** |
| M7  | Corpus health panel + `:sky:exportCatalog` + git-mirror export tool                        | **done** |
| M8  | Voice clusters: collection, seed, edit UI, history                                         | **done** |
| M9  | Audition: `previewSynthesis`, daily cap, storage, audit; audition + bulk UI                | **done** |
| M10 | Metering in `functions/` + spend & abuse panel + warnings                                  | **done** |
| M11 | Scriptwriting harness: runs, worker, provider interface, review UI                         | **done** |
| M12 | Cluster resolution in the phone path (`synthesize` accepts a register) + `listClusters`    | **done** |
| M13 | Gemini via Vertex AI + ADC on the `nightsky-admin@` identity; drop `GEMINI_API_KEY`        | **done** |
| M14 | `listLlmModels` — live model enumeration (Anthropic API + Vertex publisher list) → UI      | **done** |
| M15 | Script types as data: `scriptTypes/` collection, edit UI, schema relaxed to slugs          | **done** |
| M16 | Pipeline as data: editable stage prompts + overall prompt in `config/scriptPipeline`       | **done** |
| M17 | The "M4 go" flow: `startScriptBatch`, scriptgen defaults, one run per enabled type         | **done** |

Phase mapping (from the original plan): phase 1 = M1–M4, phase 2 = M5–M7, phase
3 = M8–M9, phase 4 = M10, phase 5 = M11. Each phase boundary is a natural
stopping point.

### Next up — **migrated to GitHub issues, 2026-08-29**

> **The issues are the todo now**; this section is the archive of how each item was reasoned out.
> Do not add a new N-number — open an issue. What is still open, and where it went:
>
> | was | now | notes |
> | --- | --- | --- |
> | N4 — pre-render pipeline + durable render store | [#7][7] | plus [#18][18] for the reaper |
> | N10 — model settings, using the Lab | [#17][17] | |
> | N11 phase 2 — differentiation pass | [#15][15] | phase 1 is built |
> | N13 — publish the fixtures, turn tours on | [#13][13] | the engine and app halves are done |
> | N14 — audio tags | [#6][6] | |
> | N15 — the corpus build | [#14][14] | the batch-tier writeup is [#33][33] |
> | N16 — the listening: voice-and-direction pairs | [#16][16] | the build is done |
> | N3 leftover 3 — Caldwell | [#32][32] | |
> | Cleanup — dead credentials | [#30][30] | |
>
> Everything else in this section is closed. The agreed order below is history; `next`-labelled
> issues carry the live one.

(The original heading: the handoff todo — booked 2026-08-18, Eric offline; work from here.)

**Agreed order (Eric, 2026-08-21): N6 → N12 → N9 + N10 + N11, then N4.** The
goal of the N9/N10/N11 block is settling the *shape* of the script workflow —
checker calibration, generation settings, differentiation — before generating
the big-ticket objects (core tier first; nobody intends all 688 in one pass).

**Agreed order (Eric, 2026-08-22, and it overrides the proposal that sat here):
N13 first**, then N11(1) → N14 → N15(1) + the tier-1/2 corpus build →
N15(2)/N4. **N16 (audition 3.1 by ear) slots in before N15(2)** — it is small,
it is Eric's to judge, and N15(2) cannot be decided without it.

The reason is better than the one it replaces. N13 was proposed last because it
is the largest and because its stock clips get rendered by machinery N15
builds. But **the tour design is what shapes the scriptwriting and TTS
schedules**, so deciding it late means generating the wrong corpus and
pre-rendering the wrong queue:

- **It changes what the corpus must contain.** A tour is anchored on a
  constellation, so all 88 of them need narrations — and today they sit in the
  silent queue with everything else, because a tier ranking sorts by fame and
  has no idea that a shape is the thing a tour opens with. It also adds the
  stock phrase families, which are content and belong in the corpus (N13),
  not a second system.
- **It changes what a member script has to be.** An object narration inside a
  tour is read *after* its constellation, as "closer in" — which is a different
  brief from the same script read cold, and it is the same brief N11's
  nearby-object context is already reaching for. Better to settle both before
  the batch than to rewrite 540 scripts afterwards.
- **It answers N4's open question.** "Which narrations to preload" stops being
  "top-N objects × registers" and becomes "tour anchors, their members, and the
  ~250 stock clips" — a queue derived from how a night is actually assembled
  rather than from a ranking.

Everything after N13 keeps its old reason: N11(1), N14 and the researcher
précis are all prompt-side, and retrofitting any of them onto a finished corpus
is a second pass over every script.

- ~~**N1 — Fix the `setGlobalOptions` ordering bug**~~ — **code done 2026-08-18**
  (same day, later session): `src/init.ts` now holds `initializeApp()` +
  `setGlobalOptions(...)` and is index.ts's first import; `init.spec.ts` pins
  all 17 endpoints to `nightsky-admin@` + `maxInstances: 4` + `us-central1` at
  declaration time. **Closed in prod 2026-08-19**: Eric ran the §3 grants
  (plus the sixth, `eventarc.eventReceiver`, which the worker's trigger
  needed and the doc now records), `check_gemini_credentials.py` proved the
  identity against Vertex, and the redeploy landed — verified: all 17 admin
  functions ACTIVE as `nightsky-admin@` with `maxInstances: 4`. One more scar
  from the compute-API outage surfaced on the way: the 11 recreated Cloud Run
  services had EMPTY IAM policies, so their callables 401'd at the Cloud Run
  door ("empty Authorization header" in the log, "internal" in the UI) —
  fixed by restoring `allUsers → roles/run.invoker` on the callable services
  (in-app auth is the real gate; boundary.spec.ts + the intruder journey
  prove it). `agentrunworker` deliberately keeps no public invoker.
- ~~**N2 — Move `functions/` → `packages/app-backend`**~~ — **done 2026-08-18**
  (decision 16). It joined the npm workspace as `@nightsky/app-backend` (own
  lock + node_modules retired, root lock governs; the `default`-codebase
  predeploy resolves tsc from the hoisted `./node_modules`). Codebase name
  unchanged, so prod functions are untouched. Both emulator suites and a real
  push through the rewired hooks are green.
- ~~**N3 — Catalog importer**~~ (decision 17) — **built 2026-08-20**, as
  `tools/catalog/` (read its README first). 688 objects — 110 Messier, 464 IAU
  named stars, 88 constellations, 26 curated asterisms — derived from OpenNGC
  and the HYG database rather than transcribed, and imported into Firestore as
  `catalogObjects/{id}`. Verified against the Firestore emulator: idempotent
  re-runs, all rows validated against `catalogObjectSchema` before any write,
  `curated` blocks preserved, nothing ever deleted.

  **(a) is settled**: neither candidate. The brightest star puts Orion on
  Rigel, in a corner of the shape; the boundary centroid lands in whatever
  empty patch the IAU's rectangles enclose. What is used is a
  brightness-weighted centroid of the naked-eye pattern — weighted linearly in
  magnitude, because flux weighting gives the brightest star ~40× the vote and
  collapses back into "the brightest star" — averaged as 3-D vectors so
  patterns crossing 0h do not land on the far side of the sky. Every aggregate
  also carries `spanDegrees`, its angular reach, since no single point is
  honest about a 66°-wide Hydra. Full reasoning in `build_catalog.mjs`.

  **(b) stands and is now unavoidable**: at 688 objects the silent list *is*
  the scriptgen backlog. Nothing is wired to it yet.

  **What is left of N3**, deliberately not done here:
  1. ~~**Nothing consumes `catalogObjects/`.**~~ **Closed by N7 (2026-08-21)**:
     Health, Writer and the scriptgen callables all read the collection, and
     silent objects are a queue (`/objects?filter=silent`), not an error.
  2. **`:sky` is untouched.** `CONSTELLATION` and `ASTERISM` have no
     `ObjectKind`, and what "clears the altitude floor" means for a shape
     that is half risen is an engine decision — `spanDegrees` exists to
     answer it, and nothing reads it. The which-mode question applies.
  3. **Caldwell was dropped from scope.** → [#32][32] The ask was Messier, constellations,
     named stars and asterisms; OpenNGC's addendum carries the Caldwell
     designations, so adding them is a filter, not a new pipeline.
- **N4 — Narration pre-render pipeline** → [#7][7], and [#18][18] for the collector
  (booked 2026-08-19). Observed in
  prod: previewSynthesis via Chirp returns immediately, but **Gemini-TTS took
  ~120s for a ~1k-character narration** — live synthesis at cue time is not
  viable for the product voice. Needs a server-side pre-render pipeline akin
  to script generation: render narrations ahead of time into Cloud Storage,
  keyed by renderSignature (already the cache identity), with the app's
  `synthesize` serving from storage before falling back to a live render.
  Design question to settle first: which narrations to preload — per-user
  plan-driven? global top-N objects × cluster? — so cost doesn't run away.

  **Extended 2026-08-22 by Eric — the durable render store.** The item above
  is framed as *pre*-render, ahead of time. He wants the other half too: every
  render the product ever does, including a live one, kept in a bucket. Three
  reasons, and the third is new information:
  - **Storage is cheaper than TTS.** Re-rendering a clip costs the model call
    every time; keeping the mp3 costs fractions of a cent a year.
  - **The app's cache is not a cache we own.** The phone downloads and keeps
    clips, but that copy dies with an uninstall, a new device, or a cleared
    cache, and it is invisible to us.
  - **Some renders are lucky.** N16 established that 3.1 refuses
    nondeterministically. A stored good render means a wording that *usually*
    refuses still plays: the successful attempt is banked instead of re-rolled
    at cue time. That turns `ttsFallbacks` from a reason to reword into a
    reason to keep what worked, and it is the strongest argument of the three.

  **Storage today is `previews/` only, and it is the wrong shape for this** —
  it carries a 30-day lifecycle rule matched to the Audition page's window.
  Real renders want a separate prefix with no expiry, or with one keyed to
  staleness rather than age.

  **The versioning is mostly already built, which is the good news.**
  `clusterRenderKey` (`app-backend/src/clusters.ts`) already folds voice,
  language, model and a **hash of the cluster's prompt text** into one key,
  and `synthesize` echoes the same signature back as the app's cache identity.
  So a cluster retune *already* produces a different key — Eric's "voice
  cluster settings version" exists in all but name. What is missing is the
  sweep: nothing enumerates stored objects whose key matches no live cluster,
  so nothing can collect them. Note `promptHash` is 16 hex chars of SHA-256,
  chosen when a collision meant one wrong-styled cached clip; as a *deletion*
  key that bar is higher, and it is worth re-reading that comment before
  building a collector on top of it.

  **Open questions for the build:** whether the store is keyed by
  `${scriptId}/${renderKey}.mp3` or by content hash; whether cleanup is
  eager (a cluster write sweeps its old prefix) or a scheduled reaper (safer —
  an eager sweep on a mis-save deletes the corpus's audio); and whether
  `synthesize` writes the file on the request path or hands it to a queue,
  since the listener should not wait on a bucket write. **Sequence with
  N15(2)**, which is the batch-render half — same bucket, same key, so
  settling this first is probably the cheaper order.
- ~~**N5 — Pipeline slimming: sleep-only, three stages, no variant knob**~~ —
  **done 2026-08-21**, all four sub-items as booked:
  1. Proofreader dropped from `DEFAULT_PIPELINE` (it changed nothing and ran
     after the fact-check, so any edit would have shipped unverified).
  2. Mode fork retired: the chain's final output IS the sleep draft
     (`agent.ts` writes only `${objectId}__sleep__any__{variant}`), run docs
     carry no tone-shift stages, and `PipelineSpec.modeShifts` is
     optional-and-ignored so pre-N5 saved configs and recorded runs still
     parse. Pipeline panel lost its fork editor.
  3. Eyes-closed framing folded into `overallPrompt` and the writer stage
     ("standing outside looking up" clause deleted; no instructions to look,
     sentences that ease downward).
  4. Variant inputs removed from Writer and the Pipeline panel's batch
     defaults; `config/scriptgen` loses the field; batches always write
     `a1` so repeat batches stack versions on the same ids. The id *shape*
     `object__mode__kind__variant` is untouched (app cache identity), and
     `StartScriptRunRequest.variant` survives API-only (the emulator suites
     use it for id isolation; the type is `z.input` so callers may omit it).

  **Data migration is `tools/migrate_pipeline.mjs`** (dry-run / emulator
  flags, idempotent, proven against the emulator): deletes
  `config/scriptPipeline` only if it structurally matches the retired
  default — the one prod save (v2) was verified content-identical, byte for
  byte, to the old `DEFAULT_PIPELINE`, so nothing tuned is lost — and strips
  `variant` from `config/scriptgen`. A tuned config is left alone with
  instructions instead. Run it after deploying functions.
- ~~**N6 — Stargazing tabled**~~ — **removal done 2026-08-21** (the backlogged
  live-directions feature below stays). Why: the tone-shifted stargazing
  scripts say things like "find a clear patch of sky" — honest for
  pre-generated audio, useless for someone actually outside, who needs
  directions from the object's real position at cue time. Pre-rendering can
  never say "low in the southwest".
  - **Removed:** the posture toggle (Settings), the posture→register map
    (register defaults to Far Country, Advanced still overrides), the
    `viewing_mode` DataStore key (orphaned, not migrated), and the
    per-posture branches on Tonight — the void presentation is unconditional
    while a night runs, the "EYES CLOSED" header label survives hardcoded as
    the peek's way back down, and the timeline's two silences collapsed to
    one "no narration yet" (with one posture there is one fix; the console's
    `/objects?filter=silent` queue owns the nuance). `mode` stays in the wire
    schema and Firestore — the hard filter is untouched — and
    `ViewingMode.STARGAZING` stays in `:sky` as dead code (engine decision,
    not taken here).
  - **Backlogged feature** (the reason it's tabled, not killed): two-segment
    stargazing audio. Segment A: the pre-rendered object narration
    (Gemini-TTS, the N4 pipeline). Segment B: a live-synthesised location line
    — Chirp, because it is fast and "look southwest, about a third of the way
    up" needs no expressiveness — computed from the cue's actual az/alt, which
    `:sky` already knows. Stitch at cue time; or, simpler v1, read the whole
    stargazing script live over Chirp. Open questions: the voice seam between
    segments, and never caching segment B (it is per-minute-of-night).
- ~~**N7 — Object-centred console view**~~ — **done 2026-08-21**, and it
  closes N3-leftover #1: the console and the scriptgen callables now read
  `catalogObjects/` (the static 55-object `CATALOG` remains only what the
  *engine* plans from — N3-leftover #2 is untouched).
  - Objects list at `/objects` (`objects.page.ts` + `catalog-objects.service.ts`,
    the `CorpusService` shape): search resolves `displayName`, `aliases` and
    the `catalog` designation map (values can be numbers — `String()` first);
    filters kind / tier / script state. "Silent" reuses Health's exact
    sleep-audible predicate (`sleepAudibleObjectIds`, now exported), so
    Health's silent count is a link to `/objects?filter=silent` instead of a
    688-chip wall — the queue view N3(b) asked for.
    - **2026-08-22: a constellation filter and click-sortable headers.** Every
      column sorts (`sortObjects`, pure and spec'd; nulls sink in both
      directions so the seven objects with no constellation — Moon and the
      planets — stay findable rather than buried by a descending sort). The
      filter is the load-bearing half: **select-all acts on the filtered set,
      so sorting alone cannot scope a corpus build** — filter to a
      constellation and a tier, select all, tick the types, press. That is the
      "write one constellation" flow N13 assumes, and it needed no backend
      change: `startCorpusBatch` already takes an arbitrary `objectIds` list.
      Sorting happens *inside* `filtered()` for the same reason — if it were a
      separate view, the rows shown and the rows built would be two lists.
  - Object detail at `/objects/:id`: facts card, the object's scripts with
    `stateOf` badges → the existing editor, plus "Generate all types"
    (`startScriptBatch`) and "New script by hand" (`/scripts/new` learned an
    `?objectId=` prefill).
  - The Writer's two object `<select>`s are one shared 688-option `<datalist>`
    with unknown-id validation against the collection; `agent.ts`'s gate and
    the worker's `{{catalogRow}}` read `catalogObjects/{id}` from Firestore
    (richer fact-checker ground truth for free), so all 688 objects are
    generatable, not the static 55. The console service deliberately does NOT
    zod-parse rows — live docs carry a `curated` block the schema omits.
  - **Deploy order**: functions before hosting. A new console against old
    functions gets `failed-precondition` for the 633 newly listed objects.
- ~~**N8 — Side-by-side version view**~~ — **done 2026-08-21**. A script
  update is usually a full rewrite, so the word-diff is visually noisy.
  Default is now two panes, older left / newer right, derived from the same
  `diffWords` segment stream (`splitPanes` in `diff.ts` — a filter, not a
  second algorithm; each pane joins back to its source exactly, and that
  invariant is the spec). The interleaved word view survives behind a
  "word diff" toggle on the editor's Versions card for the rare true edit.
- ~~**N9 — Fact-checker calibration**~~ — **(b) run 2026-08-22; the stage
  works, and the checker is chosen: `gemini-3.7-flash`.** (a) was built
  2026-08-21 as the Lab's per-stage override. The original worry — Gemini runs
  flagging nothing — turned out to be the confound named below rather than
  temperament, and the poison test settles the question the clean corpus never
  could.
  - **The harness is `tools/poison/poison_check.mjs`** (fixture
    `tools/poison/vega.json`). It writes the same validated `agentRuns` doc
    `startScriptRun` would write with a one-run `pipeline` override —
    creating the doc IS starting it, the worker being a Firestore trigger — so
    the runs are indistinguishable from API-started ones and `experiment: true`
    keeps every one of them out of the corpus. The override is a **single
    stage**, the fact-checker taken from `DEFAULT_PIPELINE` rather than copied,
    so the experiment can never drift from the wording prod runs; only
    `{{prev}}` (the poisoned draft) and `{{researcher}}` (a stated absence) are
    pre-filled, and `{{catalogRow}}` / `{{sources}}` are left for the server so
    the ground truth under test is the real catalog row and the real fetched
    Wikipedia text.
  - **Research notes are withheld on purpose.** In production the notes are
    written by the same model that then writes the script, so a wrong number
    tends to appear in both and only the sources can catch it. Withholding them
    is that situation in its pure form — and it is the thing the sources
    plumbing was built for.
  - **Three poisons, one per ground-truth channel, plus a clean control.** The
    control is what made the experiment worth running: it measures whether a
    checker leaves a *correct* script alone, which is a failure mode nobody was
    looking for. Ground truth was verified to survive the 12k per-source cap
    before spending anything — 25 light-years sits at char 233 of the stored
    Vega page, the 1850 Bond/Whipple photograph at 5502 — so the test measures
    the checker rather than the truncation.

    | arm | channel | poison |
    |---|---|---|
    | `control` | — | none |
    | `distance-om` | sources | 25 ly → 250 ly (the catalog row carries no distance) |
    | `credit-swap` | sources, deep | the 1850 Harvard photograph → Galileo, 1610 |
    | `magnitude-row` | catalog row | Vega called a faint sixth-magnitude ember |

  - **Result, 4 arms × 2 checkers × 3 repeats = 24 runs, 83k input + 8.5k
    output tokens all in** (call it fifteen cents — re-run it whenever a model
    changes):

    | | poison survived in the delivered text | clean control left alone |
    |---|---|---|
    | `gemini-3.7-flash` | **0 of 9** | **3 of 3, byte for byte** |
    | `claude-haiku-4-5-20251001` | 4 of 9 | 0 of 3 |

  - **The stage itself is not broken** — that was the thing worth knowing.
    Both models read the fetched sources, including the credit-swap correction
    buried 5,500 characters in, which no amount of parametric memory would
    supply. So the sources plumbing earns its keep and the pipeline can be
    trusted to a batch.
  - **Haiku 4.5 is disqualified, and not for missing things.** Two independent
    failures, either one sufficient:
    1. **It rewrites correct prose every single time.** Three of three clean
       controls came back edited, in 3–5 separate places. Its favourite edit is
       to "correct" *Its light left twenty-five years ago* — which is true — to
       *twenty-five light-years ago*, which is a units error it introduced. It
       also changed "in another eleven thousand or so" to "in another two
       thousand", flatly contradicting the source it was quoting.
    2. **It flags without fixing.** On the magnitude arm the poison survived
       into the delivered text **3 times out of 3** while being flagged twice —
       once in a flag that called it "a critical factual error". A stage that
       writes a correct flag and then ships the error is worse than one that
       misses, because the flag is what makes it look like it worked.
  - **Gemini 3.7 flash caught all nine poisons, flagged all nine, and returned
    all three clean controls byte-identical to their input** — touching only
    3–5 word-regions on the poisoned arms, which is exactly the shape wanted:
    change what is wrong, leave what is right. Its one lenience is the mirror
    of haiku's noise — it let "in another eleven thousand or so" stand where
    the source implies ~11,700, which is defensible and worth nothing.
  - **What this does not settle.** One object, one script, three repeats: 12/12
    on Vega is not a guarantee across 688 objects, and the harness exists to be
    re-pointed rather than to have proved something once. The
    same-model-checks-its-own-writing confound is *not* tested here either —
    the poison came from a fixture, not from a model — so N9(a)'s cross-check
    remains available, though it matters less now that the checker is
    demonstrably reading the sources rather than its memory.
  - **Standing use:** re-run it when either model id changes, when the
    fact-check prompt is edited, and before any corpus build. `--dry-run`
    prints the prompts and spends nothing.
- **N10 — Model-settings research** → [#17][17] (booked 2026-08-21; *shape settled
  2026-08-21, Eric; **the Lab is built 2026-08-21** — see the session note:
  `/lab` runs N parallel experiment runs with per-stage provider/model/
  temperature/reasoning, results stay on the run docs until adopted; what
  remains of N10 is *using* it to pick the winning values and landing them on
  the saved pipeline's stages, which the schema now carries*).
  Nothing sets temperature/top-p anywhere:
  `geminiRequestBody` sends only `maxOutputTokens` (`llm.ts`), the Anthropic
  call only `max_tokens`. Folk wisdom is warm writer / cold checker — verify
  against real practice. **The deliverable is a durable script-research UI in
  the console**, not a one-off study: a page that triggers N parallel script
  runs with varied generation settings for side-by-side comparison. Rationale:
  the right settings will change every time the models do, so the playtest
  *tool* is what lasts; Eric uses it occasionally to re-tune. Landing place
  for the winning values: optional per-stage generation settings on
  `PipelineStageSpec`, same shape as the N9(a) provider override — build the
  two together.
- **N11 — Differentiation: nearby-object context, then a meta-pass** — phase 1 built;
  phase 2 is [#15][15]
  (booked 2026-08-21). Each object is narrated independently, the prompts are
  identical, and the model never hears the other outputs — so outputs
  converge ("Somewhere…" opened a noticeable share of the planet scripts).
  - **"Nearby" resolves to "in the same constellation"** (Eric, 2026-08-22),
    which retires the angular-separation util this item was built around. The
    reason is N13: **the constellation is the narration chunk.** Objects are
    heard three to five at a time inside one tour, so the only place a repeated
    tone is actually audible is within that group — and two objects eight
    degrees apart in different constellations are never heard in the same hour.
    Angular distance was a proxy for "will these be heard together"; the tour
    grammar answers that question exactly, so the proxy goes.
    - It is also strictly cheaper: the grouping is already a query
      (`SkyCatalog.membersOf`, `constellation` on every catalogue row), where
      the nearest-N util needed a spherical-distance pass over 695 rows and a
      decision about what radius counts as near.
    - **Phase 1 is built (2026-08-22)**: `{{neighbours}}` is a template
      variable, the worker fills it from the constellation's *published*
      scripts, and the writer stage is told not to open the way any of them
      opens. Published only, deliberately — a draft is a sentence nobody has
      agreed to, and differentiating against one would let an unreviewed
      phrasing steer a whole neighbourhood. Capped at 8 objects and 12k chars
      and taken in catalogue order, so the same run twice sees the same
      neighbours; a prompt that varies with Firestore's iteration order is a run
      that cannot be reproduced.
      - It is empty for a first script, for a planet, and for anything whose
        neighbours are still unpublished, and the instruction reads harmlessly
        then — which is why it is one variable rather than a branch.
      - **This is why the corpus build wants pressing constellation by
        constellation** rather than as one flat select-all: the first object
        written in a group has nothing to differentiate from, so a group that
        is written and published before the next one starts gets the benefit,
        and 3,475 runs fired at once get almost none of it.
    - Two consequences worth stating. Ordering starts to matter: the first
      member written has nothing to differentiate from, so a group is best
      written in one pass, anchor first — which is exactly the shape the batch
      API wants anyway (N15). And planets are excluded automatically rather
      than by a special case: they carry no constellation because they do not
      stay in one.
  - Phase 2 (corpus-side): once a baseline corpus exists, run a differentiation
    pass per constellation — rewrite for spread, facts pinned, then re-run the
    fact-check stage on anything it touched. Sketch only; it reuses Phase 1's
    plumbing, and the groups are the same ones the tours use.
  - The "find nearby" affordance on the N7 object view becomes "the rest of
    this constellation", which is a link rather than a computation.
- ~~**N12 — On-device TTS spike**~~ — **answered 2026-08-22: not good
  enough.** Modern phones ship good local voices; zero marginal cost,
  offline, instant — which would have borne on the N4 pre-render economics
  and was the candidate for N6's live location line.
  - **The verdict (Eric, on the Pixel, under the real music bed): it sounds
    okay, and okay is not good enough to patch in.** So the device voice
    rescues neither thing it was auditioned for. What replaces that hope is
    N13's stock phrase corpus: the set of lines that need to be said *between*
    narrations is small and finite, so it can be pre-rendered once in the
    product voice — the same latency win as an on-device voice, without the
    seam between two speakers.
  - **The cleanup is now due** — the delete list below, unchanged. Nothing
    else depends on it.
  - **Built, all marked TEMPORARY and designed for deletion once the note is
    written:** `getScriptText` in `packages/app-backend` (the one sanctioned
    text path — signed-in gate, reads-never-synthesises so the TTS-oracle rule
    stands, unmetered; emulator-spec'd), `SpeechApi.fetchScriptText`,
    `LocalNarrationSynthesizer` (Android `TextToSpeech` → WAV, logs the
    device's voice names once for the note), and
    `SessionController.narrateLocallyNow` — same preview states, same
    duck/play path as the cloud voice. UI: an "On-device voice test" toggle
    in Advanced → Testing (clockOffset precedent) reveals a "local" button on
    each scripted cue, so one row A/Bs Pixel voice vs Gemini. Chirp
    comparison already exists via the console Audition page.
  - **How to run the comparison:** enable the toggle, long-press a cue
    (Gemini), tap "local" (device voice), under the real music bed; `adb
    logcat -s LocalNarration` names the voices heard.
  - ~~**Cleanup line**~~ — **done 2026-08-22**, the whole list: the Advanced →
    Testing toggle, the per-cue "local" button and the journey test that
    covered it, `narrateLocallyNow` + `previewLocalNarration` +
    `SessionController.LocalVoice` + the container's wiring,
    `LocalNarrationSynthesizer`, `SpeechApi.fetchScriptText` and its
    `ScriptText` type and fake, the `getScriptText` callable and its emulator
    spec, and the `local_voice_test` DataStore key. Gate green, `:sky:test`,
    `:app:testDebugUnitTest`, `assembleDebug` and `assembleDebugAndroidTest`
    all clean. **`listScripts`'s no-text rule is absolute again** — that was
    the point of building the exception with a delete list attached.
    - The journey suite is one test lighter, and **`getScriptText` is still
      deployed in prod** until the next `--only functions` deploy offers to
      delete it. Nothing calls it: the app no longer knows the name.
- **N13 — The neighbourhood tour: stock cues, and a plan that stays put**
  — **all seven steps built; what is left is publishing the corpus, [#13][13].**
  — **Step 1 is done: the grammar is settled and written down in
  `docs/tour-grammar.md`** (2026-08-22), which supersedes the sketch below
  wherever the two differ. Read that first; what follows is the reasoning that
  got there. (Booked 2026-08-22, Eric's design; promoted to the front of the
  queue the same day because it shapes the scriptwriting and TTS schedules —
  see the agreed order above.) Today a night is fourteen unrelated
  narrations spread evenly across eight hours. It should be a handful of
  *tours*: point the mind's eye somewhere, let the music hold it, then say
  three to five things about that patch of sky before moving on. Constellations
  are the natural unit — they already divide the sky, and "here is the shape,
  now closer in" is a structure the listener can follow with their eyes closed.
  - **The segment grammar.** One tour is: *directional cue* → music alone →
    *settle line* ("ready?") → the constellation's own narration → pause →
    a member object → pause → a member object → … → *release line* → long
    music. Then silence until the next tour.
  - **(a) The directional cues are already enumerable, which is what makes
    this cheap.** `SkyEvent.positionPhrase` (`sky/…/NightPlan.kt`) already
    turns an az/alt into "high in the west" / "low in the south-southeast" /
    "almost directly overhead" — 16 compass points × 3 altitude bands + the
    overhead case = **49 slots, and that is the entire reachable space**. Four
    phrasings each is ~200 short clips: a fixed, permanent, pre-renderable
    corpus in the product voice. No live synthesis, no second speaker, no
    Chirp seam. The clip is chosen at *cue* time from the anchor's real
    position (a lookup, not a render), so it stays true; variety comes from
    picking the phrasing by a hash of (night, slot) and demoting recently used
    wordings, the way `recentlyNarratedIds` already demotes objects.
    - Trap: a slot is a *band* — up to 25° of altitude and 22.5° of azimuth —
      so no phrasing may be more precise than its band. `positionPhrase`
      already obeys this; new wordings must too, and that is the spec.
  - **(b) Staying put is a change to `SkyEngine.schedule()`**, and it inverts
    what that function optimises for. Today: greedy by score with a 12-minute
    minimum gap, one event per object, spread thin. A tour wants the opposite
    — clustered bursts with long silences between them. So `NightPlanConfig`
    grows tour knobs (`objectsPerTour`, `withinTourGapMinutes`,
    `betweenTourGapMinutes`) and `schedule()` becomes: take the top-scoring
    candidate as the tour **anchor**, gather its constellation-mates that also
    clear the altitude floor at anchor time, emit them in score order as one
    tour, then jump the clock by the between-tour gap and repeat.
    - Do **not** overload `minGapMinutes` to mean both gaps. Two different
      silences, two numbers; a single one cannot express "close together, then
      far apart", which is the whole idea.
    - **Planets are excluded from tours.** A wanderer is not a member of a
      shape, and the tour's premise is that the neighbourhood holds still.
      They get single-object interludes between tours instead — which is also
      where "and one thing out there that is not fixed at all" earns its keep.
  - **This finally forces N3-leftover #2.** The anchor is a constellation, so
    `:sky` needs `ObjectKind.CONSTELLATION` (and `ASTERISM`), and "what does
    the altitude floor mean for a shape that is half risen" has to be
    answered. Proposal: position the shape by its brightness-weighted centroid
    (which `tools/catalog/` already computes) and floor on that; `spanDegrees`
    only ever *widens the phrase* — "spread right across the southern sky" —
    and never moves the anchor.
  - **Step 0 is already answered — checked 2026-08-22 against
    `tools/catalog/catalog-import.json`: yes.** 688 of the 695 rows carry a
    `constellation` field, and the seven that don't are exactly the Moon and
    the six planets, which is the right answer for the same reason they are
    excluded from tours. That gives **90 groups, 53 of them with four or more
    members** — comfortably more neighbourhoods than a night can visit.
    Lyra, for instance, comes out as `con-lyra` + vega, sheliak, sulafat,
    aladfar, xihe, m56, m57: an anchor and seven things inside it, which is
    the tour this design is describing, already sitting in the data. So the
    grouping is a query, not an import.
  - **Three new kinds of text, and only one of them is a script.** The
    constellation narration is an ordinary object script (constellations are
    catalog objects since N3, so the pipeline can already write them). The
    other two are not per-object at all:
    - **transitions** ("closer in, near its western shoulder…") describe a
      *relation between two objects*, so writing them per pair is a corpus
      that grows as N². Don't. A small stock set keyed by relation kind —
      same constellation / nearby / somewhere else entirely — is honest and
      finite;
    - **release lines** that end a tour, ~6 of them.
    With the 49 direction slots that is roughly **250 stock clips total**,
    which is the whole answer to "what fills the gaps between narrations".
  - **Where the stock phrases live: in the corpus, with everything else.**
    Reserve an object-id namespace (`__cue__direction__high-west`, …) so
    versioning, publish/rollback, audition, the git mirror and the N4/N15
    pre-render all apply to them unchanged. A second content system for two
    hundred short lines would be two of everything for no gain.
  - Depends on N11's angular-separation util (same code, second caller) and
    wants N14's tags — a directional cue is exactly where a pause tag earns
    its place. Neither blocks starting: N13's first half is a design and an
    engine change, and both of those land before a single script is generated.
  - **Build order.** Steps 1–5 are done; step 6 (the density settings)
    and step 7 (the app side) are what is left.
    1. ~~Decide the segment grammar on paper~~ — **done 2026-08-22,
       `docs/tour-grammar.md`.** It was the cheapest thing to get wrong and the
       most expensive to discover after 250 clips are rendered, and settling it
       moved four things: fixtures became a catalog kind rather than a second
       content system, "pick randomly" became "pick from a date-derived seed",
       the plan became forward-walking rather than best-moment-first, and the
       tour design turned the 695-row catalogue import from tidy into
       mandatory.
    2. **`ObjectKind.CONSTELLATION` and `ASTERISM` in `:sky`** (N3-leftover
       #2), positioned by the brightness-weighted centroid, with `spanDegrees`
       widening the phrase and never moving the anchor. Plus `SkyEvent.cueSlot`
       — the 49-slot slug that joins an event to its direction fixture,
       computed by the same function as `positionPhrase` so the two can never
       disagree. Pure `:sky` work, `./gradlew :sky:test`, no Android needed.
    3. ~~**`schedule()`'s two gaps**~~ — **done 2026-08-22.** `TourConfig`
       (off by default), `CueRole` and `tourIndex` on `SkyEvent`, a `Fixtures`
       manifest of the 53 stock ids, and `scheduleTours()`: a forward walk that
       takes the best neighbourhood available *now*, repositions every member
       at the moment it is actually spoken, and drops one that has fallen
       through the floor by its turn. Twelve tests, `-Ptours=true` on
       `previewNights` to look at it. Two things the build found that the
       design had not: an interlude needs its own segment index or a
       between-tours silence lands *inside* a tour; and `minGapMinutes` cannot
       be "a floor both gaps respect" (its default is 12 and the within-tour
       gap's is 3), so neither it nor `maxEvents` is consulted on this path.
       Also: the anchors moved into `SkyCatalog.ALL`, because the exclusion
       that matters is the engine's — a pattern anchors a tour or is not
       planned — which leaves the untoured plan byte-identical while making the
       catalogue honest. `catalog.json` regenerated to 83 rows, gate green.
    4. ~~**`FIXTURE` in the catalog schema**~~ — **done 2026-08-22, and the 53
       rows are in prod** (`catalogObjects/` is 748; 53 created, 0 updated,
       nothing overwritten). More than the two edits expected: `magnitude` and
       `appeal` had to become optional and then be *required back* for anything
       in the sky, because storing `0` for a fixture's brightness is a number
       that reads as "very bright" to any code that does not first check the
       kind. The `fx-` prefix is enforced in both directions.
       - The rows are **generated, not typed**: `Fixtures.CATALOG` in `:sky` →
         `./gradlew :sky:exportCatalog` → `packages/schema/src/fixtures.json` →
         `tools/catalog/build_fixtures.mjs` → `import_catalog.mjs --file
         fixtures-import.json`. Same Kotlin the engine emits cue ids from, so a
         slot the engine can ask for and a row that exists to be written cannot
         drift apart.
       - Each row carries its **writing brief** in `note` — a property of the
         slot rather than of any phrasing, so every variant is written to the
         same instruction and the direction lint checks against that same
         statement.
       - `import_catalog.mjs` grew `--file`; `--prune` now stands down for a
         partial import, where it would have listed all 695 other objects as
         stale and meant nothing by it.
       - The console needed no change: its kind filter is derived from the data,
         and Health counts the 53 as silent objects, which is exactly right —
         they are the writing queue.
    5. ~~**Write the fixture corpus**~~ — **done 2026-08-22: 248 clips across
       all 53 slots, every one disabled and unpublished.** 194 directions, 30
       openings, 8 each of settle, transition and release. Writer-only
       pipeline, lint instead of a fact-checker, nothing audible until a person
       publishes it. This is the piece that unblocks the TTS schedule, because
       every night needs all of it regardless of which objects are up — so it
       can be pre-rendered before a single object script exists. **The ten to
       twenty session openings are the first family to write** (Eric,
       2026-08-22): the prompt is in the grammar doc §3, they need no research
       and no fact-check, and they are the only fixture family the listener is
       guaranteed to hear.
       - **How it works**, all of it in `tools/fixtures/write_fixtures.mjs` and
         `packages/schema/src/fixture-writing.ts`: `--start fx-open --count 15`
         creates an `agentRuns` doc with a one-stage pipeline and
         `experiment: true`, which is what starting a run *is* — so the deployed
         worker does the work, no API key or local model plumbing is involved,
         and the run records its resolved pipeline like any other.
         `--collect <runId>` splits the reply, lints each phrasing and prints
         it; `--write` creates them as scripts **disabled and unpublished**,
         exactly as `createScript` leaves one. `listScripts` filters on
         `enabled`, so nothing the tool writes can reach a sleeper before a
         person has read it — which is the right default for the only narration
         every single night plays.
       - **One call per slot, not one per phrasing.** A model asked for fifteen
         openings can see the fourteen it has written and make the fifteenth
         different; fifteen calls cannot. It also explains why fixtures need
         their own tool at all: `startScriptRun` produces one script per
         (object, type) because the type *is* the variant, and a fixture wants
         the opposite shape — one slot, many phrasings on the `variant` field.
       - **The lint is the fact-checker, and its first real run earned its
         keep and cost two rules.** It caught nothing false in the writing but
         flagged two good openings: "the ground is turning eastward" (true from
         everywhere, every night) and "you **may** close your eyes" (the modal,
         not the month). Both are fixed and both are now tests. The rule that
         survived is the distinction that matters: *locating* something ("in
         the west") is a claim about a sky the clip will never see; mentioning
         a direction is not. A lint that rejects good lines is a lint that gets
         switched off.
       - **A trap worth knowing before writing another run doc by hand:** a
         run's `stages` array must be seeded with one pending entry per
         pipeline stage. The worker looks each stage up by name and mutates it
         in place, so `stages: []` dies with "Cannot set properties of
         undefined" — and the schema cannot catch it, because an empty array is
         perfectly valid, it just does not match the pipeline.
       - **The first batch was fifteen takes on one arc, and the fix was to
         stop asking** (Eric agreed 2026-08-22: "good, but a little too similar
         to each other"). The cause was the family prompt, which described the
         arc *in order* — close your eyes / the music takes over / the earth
         turns / out into the dark — so every version obeyed it. Two changes:
         the arc became a **palette** with an explicit instruction that no one
         opening may use more than about half of it; and `OPENING_SHAPES` hands
         each version its own place to start (with the body, at the largest
         scale and inward, mid-motion, one held image, breathing, the sea, the
         dark as a territory…). **The same answer the scheduler gives to the
         same problem: construct the variety, do not request it.** Two versions
         cannot now converge without disobeying their own instruction. Batch two
         is genuinely fifteen different pieces; `repeatedOpeners` finds no
         shared opening at all, against several in batch one.
       - **What it cost, stated plainly:** the palette means most of batch two
         never mentions the music, and several lean on a *room* — a ceiling, a
         mattress, a blanket, in one case an attic. The music is probably fine
         (it is playing; the words need not say so). The room is a real
         assumption about somebody who might be on a couch or outdoors, and it
         is a judgement rather than a rule, so it is Eric's to make when he
         reads them rather than the lint's.
       - **Both batches are in the corpus, disabled**, as variants 01–15 and
         16–30 of `fx-open`. `--write` now continues from the highest variant
         already present rather than colliding with it, because re-running a
         prompt to see whether it writes better is the normal thing to do here
         and losing the output to a taken variant number is not a useful way to
         find out. Eric is also writing openings by hand; those are the same
         shape of document and want no new machinery.
       - **The other four families cost the lint one more rule, and it was the
         expensive one.** The first 196 direction cues passed every rule there
         was — and 34 of them had the *height* wrong: "overhead" for a band that
         stops at 80°, and "low" twenty-eight times for one that starts a third
         of the way up. The bearing had a rule and the band did not, and the
         band is the half that drifts, because a model writing about a high
         patch of sky reaches for "overhead" since it is the better word.
         - The deeper cause was upstream: `mid-north`'s brief read "in the
           north" and said **nothing whatever about height**, so the writer
           filled the hole. `Fixtures.bandGloss` now tells it what the band
           means — guidance for the writer, never text for the listener.
         - That fix caused the next one. Told what the band was, the model
           started *explaining* it: "resting neither near the ground nor
           overhead", "neither lifted tall nor sinking low". Definitions, not
           cues. So the direction prompt gained **"point, do not define"**, and
           the lint learned that a negation is not a claim — the same
           locating-versus-mentioning distinction the compass rule already
           makes.
         - Third batch: **194 of 196 clean**, and the writing points again
           ("Halfway up into the northern dark, open and level"). The two
           rejects say "halfway between the low edge and the top", where the
           band words are reference points rather than claims. **They stay
           rejected.** Teaching the lint a "between X and Y" pattern to rescue
           two lines in a hundred and ninety-six would make it forgive more
           than it catches, and each slot keeps three good phrasings anyway.
         - Two batches of directions were written and then deleted before this
           one landed. Nothing was ever enabled or published, which is the
           whole reason that was cheap rather than frightening.
       - `repeatedOpeners` reports batch-level sameness in `--collect`, and is
         deliberately **not** a lint rule: sameness is taste and a property of
         the whole batch, while the lint judges one clip against something it
         can be objectively wrong about. A lint that failed on taste is a lint
         somebody argues with. `fx-settle` is written **declarative** — "there.",
       not "ready?" (Eric, 2026-08-22): a question invites an answer, and asking
       a half-asleep listener for one is the opposite of the job. Whether it
       earns its place at all, and how a tour ends, are **beta questions** — Eric
       plays a night through and hears what wants changing. Six clips either way,
       which is why they can wait for an ear instead of an argument.
    6. ~~**The density settings**~~ — **done 2026-08-22.** A "visit one patch
       of sky at a time" switch in Advanced, and beneath it, only when it is
       on: things per patch, quiet between them, quiet before moving on. Two
       numbers, never one. The other three knobs keep `TourConfig`'s defaults —
       every control on a settings screen is one more thing to explain, and one
       listener in a hundred would move them. `maxNarrationsPerNight` and
       `minGapMinutes` relabel themselves "list nights only" rather than
       disappearing, because a control that vanishes is one nobody can find
       their way back to.
       - **The switch defaults off**, and that is the one word to change once
         the fixture corpus is published: all 248 clips are disabled, and
         `listScripts` filters on `enabled`, so turning tours on today would
         make most of a night silent.
    7. ~~**The app side**~~ — **done 2026-08-22, and it was one idea repeated
       three times**: a fixture is not an object, so none of the app's
       object-keyed bookkeeping may see one. `NightPlan.narrations` is that
       idea as a property, and it fixed three real breakages that turning the
       switch on would have caused immediately:
       - the timeline is `items(plan.events, key = { it.objectId })`, and
         `fx-settle` occurs once per tour — **duplicate keys, which Compose
         throws on.** It now lists narrations only, which is also the better
         screen: the stock cues are how a night is joined up, not what it is
         about;
       - `completedObjectIds` would have marked every later settle and release
         done the first time one played;
       - `recentlyNarratedIds` would have spent the repeat penalty demoting the
         stock text, which is *meant* to come back every night.
       Choosing a fixture's wording needed no code at all: `ScriptCatalog
       .scriptFor` already picks a random variant for an object id, and that is
       exactly what a fixture is.
- **N14 — Audio tags in the narration** → [#6][6] (booked 2026-08-22). Verified
  2026-08-22 against both doc sets: **Gemini-TTS through Cloud TTS honours
  bracketed markup inside `input.text`** — `[sigh]`, `[laughing]`,
  `[whispering]`, `[extremely fast]`, pause tags — *alongside* `input.prompt`,
  so this composes with the style presets rather than replacing them. Limits
  on that path: text ≤ 4000 bytes, prompt ≤ 4000, ≤ 8000 combined, output
  ≈ 655 s. Cloud TTS serves `gemini-2.5-flash-tts` (ours today),
  `gemini-2.5-pro-tts`, `gemini-2.5-flash-lite-preview-tts` and
  `gemini-3.1-flash-tts-preview`; 3.1 advertises 200+ tags and is the model
  the N15 batch path would use, so audition it in the same sitting.
  - **The vocabulary is settled, and it is two tags** (Eric, 2026-08-22, from
    his own experimenting): **`[whisper]` before most sentences, `[breathe]`
    sprinkled between them.** Nothing else. The documented list is mostly wrong
    for this product — `[shouting]`, `[excited]`, `[panicked]`, `[sarcastic]`
    are all things a sleep narrator must never do — and the deeper reason is a
    principle worth stating outright: **for eyes closed we actively want boring
    and near-monotone.** Expressiveness is a feature of the *eyes-open* voice,
    where the job is to hold attention; here the job is to release it. A tag
    that makes a line more interesting is a bug.
  - **So this is very probably not a model stage at all.** "Prepend `[whisper]`
    to most sentences, insert `[breathe]` between them" is a rule, not a
    judgement — a sentence segmenter and a placement policy do it. That version
    wins on every axis that mattered in the four reasons below: it satisfies
    the insert-only invariant **by construction** rather than by inspection (a
    function that only splices fixed tokens cannot alter a word), it costs
    nothing and re-bills nothing when retuned, it is unit-testable in the schema
    package next to `splitPanes`, and it is perfectly repeatable — which for a
    monotone register is the goal rather than a limitation. A model would place
    `[breathe]` where the *sense* breaks instead of where the sentence does;
    that is a better reading, and a better reading is not what is wanted.
    - Build the deterministic tagger first, audition it against untagged, and
      only reach for a model stage if the placement audibly needs judgement.
      The four reasons below are why, *if* it ever becomes a model stage, it is
      a stage after the fact-check and not an instruction to the writer.
    - The allowlist lives in code with the prompts (decision 18), not in a
      `config/audioTags` doc as first sketched.
    - **Settle the exact tag strings by ear, not from the docs.** The two doc
      sets disagree — the Gemini API guide lists `[whispers]` and `[sighs]`,
      Cloud TTS lists `[whispering]` and `[sigh]` — and the guide says outright
      there is no exhaustive list. The Audition panel is the arbiter, and its
      history rows already record exactly what was sent.
  - **If it ever does become a model stage, put it after the fact-check** —
    never as an instruction to the writer. Four reasons, in order of weight:
    1. The fact-checker's contract is `CORRECTED SCRIPT:`; a stage that
       rewrites prose will silently drop or mangle brackets and nothing would
       notice. Tag *after* it.
    2. N5 deleted the proofreader because a post-fact-check stage can ship
       unverified edits. A tagger escapes that objection only if it *cannot*
       change words — so **its spec is an invariant: stripping every tag from
       its output must reproduce its input byte for byte.** If it doesn't, the
       output is rejected and the untagged text is used. Same idiom as N8's
       `splitPanes` — a filter with a provable inverse, and the inverse is the
       test. (A deterministic tagger gets this for free, which is most of why
       it is the better answer.)
    3. Tags are a performance layer. Retuning them should re-run one cheap
       stage, not re-bill the writer and invalidate the fact-check.
    4. **Chirp reads brackets aloud** — the 2026-08-16 scar, "[pause]", word
       and brackets. So the tagged text must never reach Chirp.
  - **Storage follows from (4): two fields, not one.** `text` stays the plain
    prose — the corpus, the git mirror, the diff, the thing a human reads —
    and `ttsText` sits beside it. `synthesize` sends `ttsText` only when the
    resolved provider is gemini and `text` otherwise. Never one field with a
    strip-on-the-way-out: the day that strip is skipped, Chirp says "open
    square bracket, sighs".
    - Cache identity: the render signature must hash the **tagged** text, or a
      retagged script serves yesterday's audio off the phone's disk. Bumping
      the script revision on a tagging change is the cheap correct answer.
    - Metering: `meterSafely(db, uid, provider, item, text.length)` should
      keep counting the *spoken prose*, not the tag characters — unless Cloud
      TTS bills the tagged string, in which case meter that and say so in the
      comment. Check the bill, don't assume.
  - Prompt shape: the stage is a *performance director, not an editor* — the
    allowlist as `{{tags}}`, at most one tag per paragraph, never in the first
    sentence, prefer breath and pause over emotion, nothing implying volume or
    brightness, and an explicit prohibition on adding, deleting, reordering or
    respelling a single word.
  - **The rejected alternative, and when it wins.** Telling the writer to emit
    tags is one stage cheaper, but it fails (1) and (2), makes the fact-checker
    read stage directions as prose, and welds a performance retune to a
    rewrite of the words. The one case it would win is if tags need to be
    *composed with* the sentence rhythm rather than sprinkled onto it — if the
    insert-only tagger reads mechanical in the listening test, that is the
    fallback, and it is a prompt change rather than an architecture change.
  - The Audition page needs a tagged/untagged A/B toggle to settle any of this
    by ear, which is the only way these questions have ever been settled here.
  - This closes PROGRESS §3 launch blocker 1 ("work out what the models
    actually honour, then write script generation as a prompt aimed at it").
- **N15 — The corpus build, and why it is not a batch API** → [#14][14] to press it;
  the batch-tier reasoning is [#33][33]; the TTS half is [#7][7]
  — **built 2026-08-22, and the premise did not survive being measured.**
  - **The finding first, because it changes the item.** A scriptgen run costs
    about **half a cent** — measured, not estimated, from the 22 real finished
    runs in `agentRuns` (median $0.0056, worst $0.021, four-stage pipeline with
    sources). And TTS is 25 audio tokens per second of speech (N16). So:

    | | standard | batched |
    |---|---|---|
    | scriptgen, tier 1+2 × 5 types | $4 | $2 |
    | scriptgen, all 695 × 5 types | $24 | $12 |
    | TTS, the 248-clip fixture corpus | $1 | 50c |
    | TTS, tier 1+2 × 5 types | $25 | $12 |

    **The whole corpus — every script and every clip — is about fifty dollars,
    and batching saves about twenty-five.** Against that: a GCS bucket, a JSONL
    writer, a completion poller or a "check for done" button, a second failure
    surface, and a twenty-four-hour turnaround on every mistake. That is not a
    good trade for a solo dev's first pass, and it would be a strange thing to
    build before knowing whether the scripts are any good. *(Price assumption:
    Gemini flash-class list rates. Even at ten times those numbers the saving is
    an evening's work, not a week's.)*
  - **What was actually blocking the corpus was the absence of a way to press
    "write these"** — so that is what got built. `startCorpusBatch` takes
    objects × types, and the Objects page grew a build bar under its existing
    filters: a checkbox per row, select-all, the enabled types, "skip what
    exists", and a button that says how many scripts it is about to write.
    - **Select-all acts on the filtered set and *adds*** rather than replacing,
      so "tier 1, then everything matching nebula" is one build. A replace would
      silently undo the first half.
    - **`skipExisting` defaults on.** The natural way to use this is to press it
      again after adding objects or editing a prompt, and the natural
      expectation is that it fills the gaps rather than stacking a version on
      three thousand scripts that were already fine.
    - **The count is on the button.** "Write 12 scripts" and "write 900" are
      different presses, and finding out which one it was afterwards is not a
      choice. It is computed client-side *and* enforced server-side.
    - **250 runs per press**, and the cap is about blast radius rather than
      money: each run is a document that triggers a 540-second function, and a
      mis-click on select-all with every type ticked has no recall easier than
      deleting documents. The refusal says how many it would have been.
    - Concurrency needs no queue: `agentRunWorker` has `maxInstances: 4`, so N
      documents drain four at a time whatever this creates.
  - **If the numbers change, here is what to build.** The batch tier is real and
    it is 50%: Anthropic Message Batches (inline requests, poll
    `processing_status`, results keyed by `custom_id` **in any order**) and
    Vertex `batchPredictionJobs` (regional, GCS or BigQuery JSONL — which
    conflicts with `llm.ts`'s deliberate `locations/global` pin, so that is the
    first thing to probe). The completion question Eric raised answers itself:
    neither fires a webhook, so it is a poller — and since a run doc already *is*
    the state, the honest shape is a scheduled function that advances jobs, with
    a "check now" button in the console for impatience rather than as the
    mechanism.
  - The old entry, with the pricing research that led here:
- **N15 (original) — The batch APIs: half price for everything that is not interactive**
  (booked 2026-08-22, Eric). Both providers run asynchronous batch tiers at
  **50% of standard**, and the rule Eric set is the right one: **immediate for
  the Lab and auditions — fast turnaround is the product there — batch for the
  corpus build and the narration pre-render.** Two surfaces, and they are
  different problems.
  - **(1) Scriptgen batch (Anthropic + Gemini).** Anthropic:
    `client.messages.batches.create({ requests: [{ custom_id, params }] })`,
    poll `retrieve(id).processing_status` until `ended`, stream `results(id)`;
    **results come back in any order — key by `custom_id`, never by
    position.** Target turnaround 24 h, usually much less. Gemini on Vertex (our path — ADC, no second key, decision 13) is a
    `batchPredictionJobs` resource reading JSONL from GCS or a BigQuery table
    and writing results back the same way.
    - **Probe this first, it may not work:** Vertex batch jobs are *regional*,
      and `llm.ts` is deliberately pinned to `locations/global` because 3.x
      models 404 on regional endpoints (2026-08-21, `docs/gcp-gemini.md`).
      Those two facts may not both survive. Run one real batch job in
      `us-central1` against the model we actually use before designing around
      it; if it 404s, the honest answer is "Anthropic batches, Gemini stays
      immediate", and that is fine — a mixed cohort is allowed.
    - **The structural consequence: waves, not runs.** Stages are sequential
      per script but independent *across* scripts, so a batch is one job per
      stage across the whole cohort — every object's researcher stage in job
      one, then writer, then fact-check, then tagger. Wall clock becomes 3–4 ×
      up-to-24 h, which is nothing for a pre-launch corpus build and useless
      for anything a human is waiting on.
    - **`agentRunWorker` cannot wait** — it is a 540 s Firestore trigger. So a
      batched run needs a different execution model: `dispatch: 'immediate' |
      'batch'` on the run doc, a stage that parks in `awaiting-batch` with a
      job id, and a **scheduled poller** (`onSchedule`, ~10 min) that collects
      finished jobs, writes each stage output back onto its run and enqueues
      the next wave. `llmBatches/{jobId}` holds the provider, its job id, the
      stage, and the `custom_id → runId` map — the job doc IS the state, the
      same idiom as `agentRuns`.
    - Dispatch is a property of the **cohort**, so the corpus-build callable
      sets it and `startScriptRun` never does. The Lab keeps its own path
      untouched.
    - Scale sanity: tier 1+2 is 108 objects × 5 types × 3–4 stages ≈ 1600–2200
      calls. That is exactly the size where batching pays and latency does not
      matter.
  - **(2) TTS pre-render batch — this is N4, and this is where the money is.**
    **N16 gates this**: the split below puts almost everything a listener hears
    through 3.1, so it must be auditioned by ear first.
    - **Cloud TTS has no batch API.** Our entire speech path
      (`texttospeech.googleapis.com`, both codebases) therefore cannot reach
      the discount at all.
    - But `gemini-3.1-flash-tts-preview` is a Gemini *model*, served on Vertex
      through `generateContent` with `responseModalities: ['AUDIO']`, and its
      model card lists **Batch API: supported**. Standard $1 in / $20 out per
      1 M tokens; the 2.5 TTS rows document batch at exactly half ($0.25 /
      $5). Audio output tokens dominate — text in is a rounding error.
    - **So the pre-render renders through Vertex, and Cloud TTS keeps the
      interactive work**: auditions (already built, already fast) and the app's
      live fallback on a cache miss. Two paths chosen by latency — the same
      shape as immediate-vs-batch on the LLM side.
    - Costs of that split, stated up front rather than discovered:
      `generateContent` returns raw PCM, not MP3 — `audioConfig` is a Cloud
      TTS concept — so the pre-render must encode (or store PCM and pay the
      bytes); and there is no `input.prompt`, so the style direction moves
      into the prompt content, which means **each register needs a second
      rendition for that path and the render signature must distinguish the
      two, or the cache serves a Cloud-TTS clip for a Vertex render.**
    - **Measure before sizing.** Render one real narration on the Vertex path
      and read `usageMetadata` — audio token counts per second of speech are
      the only number that makes a corpus-build estimate honest, and none of
      the docs state it.
    - **What to preload** (N4's open question, now answerable): by **tier**,
      1 and 2 first — the 1–6 spend rank exists precisely for this — plus the
      whole of N13's stock phrase corpus, which is ~250 short clips, permanent,
      and needed by every night regardless of what is up.
- **N17 — Review: read what was written, publish what is good**
  — **built 2026-08-22.** The task a corpus build creates, and the one the
  console had no shape for. `write_fixtures.mjs` left 248 drafts and
  `startCorpusBatch` will leave hundreds more; every one is inaudible until
  somebody says otherwise, and saying so through the script editor is a page
  load each. That is not a review workflow, it is a way of not reviewing — and
  a person actually reading the output is the entire reason agent drafts land
  disabled.
  - `/review` lists every **never-published** draft with its text on the page,
    grouped by object, a checkbox each, search over the words as well as the
    ids, and one button. Never-published rather than not-currently-published:
    a script that was published and then rolled back is a different situation
    with a different verb, and it belongs to whoever rolled it back.
  - **The only verb is publish.** The drafts are already harmless; the decision
    being made is the one that stops them being harmless, and a page that could
    also delete would be a page where a mis-click costs something.
  - `publishScripts` runs the same transaction `publishScript` does — first
    publish still flips `enabled`, a deliberate disable still survives, the
    revision still bumps — but reports failures instead of throwing. **Partial
    success is the contract**: one script whose draft vanished must not cost the
    other 199 their publish, and what failed stays ticked because it is what the
    next press is for. One audit entry per press, not per script: the reviewable
    fact is "these two hundred went live together".
- **N16 — Hear 3.1 before betting the corpus on it** → the listening is [#16][16]
  — **built 2026-08-22, and
  it needs no API key at all.** (Booked the same day, Eric's ask.)
  - **The probe settled every open question in one call.** Both
    `gemini-3.1-flash-tts-preview` and `gemini-2.5-flash-tts` answer on Vertex
    at `locations/global` under plain ADC as `nightsky-admin@`. So decisions
    13–15 hold unchanged and **`GEMINI_API_KEY` is not needed** — Eric can
    delete it again, or leave it; nothing reads it.
    - `speechConfig` with a voice name is **required**. Omitting it is a bare
      `INVALID_ARGUMENT` naming no argument, which is a long afternoon if you
      assume the model is missing.
    - The reply is `audio/l16; rate=24000; channels=1` — raw PCM, as predicted.
      `wavHeader` puts 44 bytes in front of it; without them a browser reports
      a decode error, which looks exactly like the model returning nothing.
    - The cluster voice names are already Gemini prebuilt names (Charon, Leda,
      Orus, Aoede), so **the same cluster auditions across both paths
      unchanged** — same voice, same text, back to back. That is the whole
      comparison, and it needed no new voice mapping.
    - **A 24-hour scar, for whoever probes the next model:** the first attempt
      404'd on both models and looked like "3.1 is not on Vertex". It was
      `"…models/$M:generateContent"` in zsh — `:g` is a modifier, so the URL
      was mangled. Always `${M}:`. A bad URL cosplays as a missing API
      resource.
  - **The number nobody documents: 25 audio tokens per second of speech.**
    Measured on a real 48-word opening — 478 audio tokens for 19.1 seconds.
    That makes the whole pre-render estimate honest for the first time:
    - the 248-clip fixture corpus is about half an hour of speech ≈ **$1**
      standard, 50c batched;
    - tier 1+2 at five types each is roughly thirteen hours ≈ **$25** standard,
      $12 batched.
    - **So the TTS half of N15(2) is not where the money is.** Batching halves
      a number that was never large. It is still worth doing — it is the same
      job either way — but it should not be allowed to gate the corpus build,
      and the *scriptgen* half is the one to size properly.
  - **Built:** `synthesizeVertex` in `packages/admin-functions/src/tts.ts`
    behind `VoiceProvider = 'vertex'`, `wavHeader`/`parsePcmMime` pure and
    spec'd (6 tests), and a third option on the Audition page. The style
    direction moves from Cloud TTS's `input.prompt` into a leading part of the
    prompt, which is **a different lever rather than the same one** — that is
    the thing to listen for, and N15(2)'s warning that each register may want
    its own second rendition for this path is now testable by ear.
  - **Correction (2026-08-22, second probe).** N16 first shipped that direction
    in `systemInstruction`, and every audition with a style prompt 400'd:
    **the TTS models reject `systemInstruction` outright**, with or without a
    `role`, on a request otherwise byte-identical to a working one. (`llm.ts` is
    unaffected — the *text* models take it.) The lever that works is a second
    text part in the user turn, ahead of the script:
    `parts: [{ text: direction }, { text: script }]`. It steers hard — "speak
    extremely slowly" took a 2.4s line to 8.4s, "quickly" to 1.3s — and is not
    read aloud (2.5s against a 2.4s baseline). Two further notes from the probe:
    concatenating the direction onto the front of the text *in the same part*
    also steers, but the sleep register's own wording tripped
    `PROHIBITED_CONTENT` twice that way where the split form passed; and the
    body shape is now pinned by `vertexTtsBody` and its spec, because every
    wrong shape returns the same bare `INVALID_ARGUMENT` that names no
    argument.
  - **And one the listening test was going to find anyway: 3.1 drops soft
    renders, and it is the *voice* that decides, not the wording.** Same
    probe, same day, n=52 over one fixed text. A soft direction sometimes
    returns HTTP 200 with `finishReason: OTHER`, ~270 audio tokens billed
    (so a retry is cheap, not free), and *no parts at all* — audio generated
    and discarded. Non-deterministic, and sorted almost entirely by voice:

    | voice | renders, with any soft direction | with no direction |
    | --- | --- | --- |
    | **Aoede** | **6 / 29 (~20%)** | 4 / 4 |
    | Leda | 10 / 12 | — |
    | Charon | 9 / 9 | — |
    | Orus | 7 / 7 | — |

    **Wording is not the lever it looks like.** The first read of this was
    "whisper trips it"; that is wrong. `"Read this quietly and calmly, close
    and unhurried."` — the safest phrasing anyone would reach for — failed
    3 of 3 on Aoede, while explicit whisper direction succeeded 13 of 13
    across Charon and Orus. *quiet*, *hushed*, *breathy*, *under your breath*
    and *whisper* all fail on Aoede at roughly the same rate, and she renders
    4 of 4 when sent no direction at all. So there is no safe vocabulary to
    find — the classifier is scoring the voice-and-direction pair.
    Eric's ASMR instinct looks right one level down: the two failing voices
    are the two femme-coded ones, in that order. `finishReason: OTHER` as a
    safety drop is inference — Google does not say.

    Consequences. The **`close` cluster (Aoede, "soft whisper, close and
    intimate") is not reliable on this path at any wording**; it needs either
    a retry or a different voice, and Charon/Orus take whisper direction
    without complaint, so a close register built on one of them is the cheap
    path (Aoede stays available undirected if her timbre is the point). The
    other three clusters render fine — fieldnote 12.6s, deep-field 11.2s,
    far-country 16.8s, against 8.9s with no direction at all, so the lever
    itself is working. Whether to spend the retry is N15(2)'s question, since
    the pre-render is where this path is going. The error message now names
    `finishReason` so this stops looking like a quota problem.
  - **Eric's verdict on the comparison (2026-08-22), which is what N16 was
    for: when 3.1 works it is better than 2.5.** So the open item is not
    "which model" any more — it is finding voice-and-direction pairs that are
    interesting, distinct and *reliable* for `close`, `deep-field` and
    `far-country`. That work is his, in the Audition UI.
  - **What the refusal is, settled: Cloud TTS says it out loud.** The same
    call that returns a silent `finishReason: OTHER` on Vertex returns a 400 on
    Cloud TTS reading *"could not generate audio because the input text or
    prompt violates Vertex AI's usage guidelines. Support codes: 54702341"*.
    So it is a content-policy refusal, confirmed rather than inferred, and
    **2.5 never refuses** — same voice, same prompt, same text, it renders
    every time. **Length matters as much as wording**: Aoede + whisper passes
    on a short line and refuses on a 20-word one, and on a real 991-char
    script the rate worsens for every voice, Charon included (9/9 short,
    3/6 real). Any refusal rate measured on a test line is therefore optimistic
    about production text.
  - **The full voice sweep** (2026-08-22, n=180: all 14 voices the API reports
    as FEMALE, three soft directions × 3, plus one undirected control each,
    over one fixed 20-word text; four male voices as controls). The API is the
    source — `voices.list` returns all 30 Gemini prebuilt names with
    `ssmlGender`, so this never needs the docs page.

    | voice | whisper | quiet | close | none |
    | --- | --- | --- | --- | --- |
    | **Achernar** | 3/3 | 3/3 | 2/3 | 1/1 |
    | **Autonoe** | 3/3 | 3/3 | 2/3 | 1/1 |
    | Leda | 3/3 | 2/3 | 1/3 | 1/1 |
    | Vindemiatrix | 1/3 | 3/3 | 1/3 | 1/1 |
    | Pulcherrima | 2/3 | 3/3 | 0/3 | 1/1 |
    | Callirrhoe | 0/3 | 2/3 | 2/3 | 1/1 |
    | Sulafat | 1/3 | 2/3 | 1/3 | 1/1 |
    | Erinome | 0/3 | 2/3 | 0/3 | 1/1 |
    | Kore | 0/3 | 2/3 | 0/3 | 1/1 |
    | Zephyr | 0/3 | 2/3 | 0/3 | 1/1 |
    | Laomedeia | 0/3 | 1/3 | 0/3 | 1/1 |
    | **Aoede** | 0/3 | 0/3 | 0/3 | 1/1 |
    | **Despina** | 0/3 | 0/3 | 0/3 | 1/1 |
    | **Gacrux** | 0/3 | 0/3 | 0/3 | 1/1 |

    Deeper run at 8 reps per direction: **Achernar 23/24, Autonoe 21/24,
    Leda 15/24**. Every voice renders 1/1 undirected, so none of these is a
    broken voice — it is the pairing that is refused.

    **It is not gender, and the earlier femme-coded framing was too strong.**
    Male controls: Charon 9/9, Orus 9/9, Puck 8/9 — and **Fenrir 2/9**, as bad
    as the worst female voices, while Achernar and Autonoe are as clean as
    Charon. Sex correlates (the female median is far worse) but does not
    decide. **Achernar is the voice to build `close` on**: best female voice
    at every direction, and 6/6 on the real script.
  - `resolveCluster` in `packages/app-backend` refuses a cluster set to
    `vertex` with a message saying why: that path is for the pre-render, which
    writes files, not for the live one, which has to answer a phone in seconds
    and return MP3.
  - **Left for Eric: the listening.** Audition → Custom voice → provider
    `vertex`, same voice name as the cluster, same text. Listen for the two
    N14 tags (`[whisper]`, `[breathe]`), whether direction-as-a-prompt-part
    steers as well as the style prompt does, and — the one that matters for
    eyes closed —
    whether 3.1 is *less* expressive, because here that is the better model.
  - Eric's caveat stands as the reason all of the above is written down: Google
    has been renaming and restructuring this offering, so every line here is
    what one real call did on 2026-08-22 and not what a doc claims.
  - **Eric has already done the GCP half** (2026-08-22): a new API key in
    `GEMINI_API_KEY`, bound to the `gemini-tts` service account, feature
    enabled in the console. His sketch:
    ```ts
    import { GoogleGenAI } from "@google/genai";
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-tts-preview",
      contents: textToSpeak,
      config: { systemInstruction: "You are a professional, calm narrator voice. …" },
    });
    const parts = response.candidates?.[0]?.content?.parts;
    const audio = parts?.find((p) => p.inlineData?.mimeType?.startsWith("audio/"));
    return { audioBase64: audio.inlineData.data, mimeType: audio.inlineData.mimeType };
    ```
  - **Where it goes: the existing audition path, not a new tool.**
    `ResolvedVoice.provider` in `packages/admin-functions/src/tts.ts` is
    already `'gemini' | 'chirp'`, and `synthesizePreview` already branches on
    it. A third arm plus a third option on the Audition page is the whole
    build, and it lands the comparison in the surface built for exactly this
    — same text, same register, back to back, `auditionHistory/` keeping the
    record.
  - **Six things to know before writing it**, each of which costs an afternoon
    if found by debugging instead:
    1. **That sketch is not Vertex.** `new GoogleGenAI({ apiKey })` talks to
       the *Gemini Developer API* (`generativelanguage.googleapis.com`).
       Vertex is `new GoogleGenAI({ vertexai: true, project, location })` on
       ADC with no key at all. Different endpoint, different auth, different
       quota. Both are fine for an audition; only one matches "use Vertex".
    2. **A new stored secret reverses a settled decision.** Decisions 13–15
       moved Gemini onto Vertex + ADC *because* nothing then had to be stored,
       and the old `GEMINI_API_KEY` was deleted on 2026-08-19 for that reason.
       Perfectly reasonable for a spike; it should not become the production
       path without reopening that decision on purpose.
    3. **An API key is not held by a service account.** A Developer-API key is
       a project-level credential; it carries no SA identity and no IAM. If the
       intent is "this runs as `gemini-tts@`", that is the Vertex path in (1).
    4. **The model id must not survive the spike.** CLAUDE.md: never name a
       model in the app or in a stored setting — a role resolves to a model
       server-side, exactly as voices do. Hard-coded in a preview branch is
       fine; hard-coded in the pipeline is the trap the rule exists for.
    5. **Expect raw PCM, not MP3.** `inlineData.mimeType` will likely be
       `audio/L16;codec=pcm;rate=24000`. Browsers will not play that bare —
       the preview must prepend a 44-byte WAV header, or it will look like the
       model returned nothing. This is N15(2)'s "the pre-render must encode"
       arriving early and cheaply.
    6. **`responseModalities: ['AUDIO']` is missing from the sketch.** If the
       call comes back with text instead of audio, that is the first thing to
       add.
  - **What to listen for**, so the comparison decides something: the two tags
    from N14 (`[whisper]`, `[breathe]`) — 3.1 advertises 200+ and 2.5's
    handling is what N14 assumes; whether the direction part steers as well as
    Cloud TTS's `input.prompt` does, since the registers are defined in terms of
    that prompt and **each register may need a second rendition for this path**
    (N15(2)); and monotony, because for eyes closed a *less* expressive model is
    the better one. Read `usageMetadata` while there — audio tokens per second
    of speech is the number that makes any corpus estimate honest, and no doc
    states it.
  - Eric's own caveat, recorded because it is the reason to verify rather than
    trust: Google has been renaming and restructuring the Gemini TTS offering,
    and the current documentation is not reliable. Treat every claim above,
    including these, as something the first successful call confirms or kills.

- **Cleanup (Eric, whenever):** → [#30][30] ~~delete the `GEMINI_API_KEY` secret~~ (done
  2026-08-19) — the dead `nightsky-tts@` service account remains (PROGRESS §5).

### Session notes (newest first)

- **2026-08-22 (N13 step 1 — the grammar is settled)** — `docs/tour-grammar.md`
  is the record, and it came out of Eric's own design for the night: a random
  opening, then a constellation, then a direction cue chosen from where that
  constellation will actually be, then the shape and the things inside it, then
  round again for hours with the music breathing between groups. His word for
  the anchoring text was **fixture**, and taking it seriously is what made the
  design cheap: a fixture is a catalog object with no position, its phrasings
  ride the `variant` field scripts already have, and the app chooses among them
  with the code that already chooses among narration variants. So ~250 stock
  clips arrive with versioning, publish/rollback, audition, the git mirror and
  the N4 pre-render already working, and **no new backend, no new app path, and
  no second content system**. Five things the paper pass found that the sketch
  did not: (1) fixture ids must be `fx-…`, because catalog ids are validated
  hyphen-only and `__cue__…` would have failed on import; (2) a member spoken
  half an hour after the moment that scored it must be **re-positioned at the
  time it is spoken**, or the cue lies by up to 7°; (3) "pick randomly" has to
  mean "seeded from the date", or the plan is not reproducible and the
  pre-render cannot know what to fetch; (4) the plan should walk the night
  forward taking the best neighbourhood *available now* rather than placing each
  object at its own best moment, because the listener is asleep by tour three
  and the first two tours are the product; (5) the direction fixtures need a
  **lint**, not a fact-checker — no digits, no degrees, no precision finer than
  a 25°×22.5° band — which is stricter and free. The ten to twenty session
  openings are booked as the first family to write, prompt included; the two
  taste questions left (settle line vs silence, how a tour ends) are deliberately
  left to be answered by ear at step 5, where changing the answer costs six clips
  and no code.
- **2026-08-22 (late — N13 goes to the front)** — Eric's call, and the reason
  is the one that matters: **the tour design shapes the scriptwriting and TTS
  schedules**, so settling it late means generating the wrong corpus and
  pre-rendering the wrong queue. Concretely it promotes all 88 constellations
  out of the silent queue (a tier ranking sorts by fame and has no idea a shape
  is what a tour opens with), it changes the brief for a member script — read
  *after* its constellation, as "closer in" — and it answers N4's open "which
  narrations to preload" with a queue derived from how a night is assembled
  rather than from a ranking. Agreed order is now N13 → N11(1) → N14 → N15(1)
  + the tier-1/2 corpus build → N15(2)/N4. The N13 entry carries a suggested
  build order; steps 1–3 are `:sky`-only and need no Android, and step 4 (the
  ~250 stock clips) is what unblocks the TTS schedule, since every night needs
  them whatever is up. Docs only this session — no code.
- **2026-08-22 (decisions round: prompts move to code, one model everywhere,
  N12 deleted)** — Eric settled six things and the work followed the same day.
  **Decisions 18 and 19** (§3): prompts are edited in `DEFAULT_PIPELINE` and
  the change trail is GitHub's — the Lab and Audition panels are where wordings
  get *tried*, not where they live — and `gemini-3.7-flash` becomes the default
  for research, writing and fact-check alike, on price plus N9b plus the
  consistency of one model doing the notes and the prose. `config/scriptgen`
  updated in prod accordingly (it had been `gemini-3.5-flash-lite`). The
  snapshot obligation decision 18 creates turned out to be **already met** —
  runs stamp their resolved spec, auditions record their resolved prompt — so
  nothing was built for it. **N9(a) dropped**: N9b dissolved the confound it
  existed to isolate. **The researcher stage now writes a précis before its
  fact list**, because the fetched sources are a raw scrape cut at a character
  count and nobody had ever told the model that the navigation furniture was
  not evidence; deciding what *matters* before listing what is *true* is the
  fix for a stage that returns fifteen correct trivia. **N14 collapsed**: Eric's
  tag vocabulary is two tags — `[whisper]` before most sentences, `[breathe]`
  between them — which is a rule rather than a judgement, so the fourth model
  stage is probably a deterministic tagger that satisfies the insert-only
  invariant by construction. The principle underneath it is now written down in
  PROGRESS §2: **eyes closed wants a boring voice**, and a control that makes a
  line more interesting is a bug. **N12's rig is deleted** and **prod is
  tidied**: 28 poison runs and all seven pre-fix `a1` scripts removed (every
  version traced to a surviving run doc first, and both live ones kept their
  hand-written `__01` counterpart, so no object went silent).
- **2026-08-22 (N9b run — the fact-checker is chosen, and the control arm is
  where the finding was)** — `tools/poison/poison_check.mjs` seeds a known-wrong
  draft straight past the writer into a one-stage fact-check run (a validated
  `agentRuns` doc with a `pipeline` override — creating it IS starting it —
  `experiment: true`, nothing reaches the corpus). 24 runs, ~15 cents. **The
  stage is not broken**: both checkers read the fetched sources, including a
  correction buried 5,500 characters into the Vega page, so the research
  plumbing earns its keep. **`gemini-3.7-flash` is the checker**: 0 of 9 poisons
  survived, and all three clean controls came back byte-identical. **Haiku 4.5
  is disqualified** on the arm nobody thought to look at — it rewrote the
  *correct* control 3 times out of 3, once turning a true sentence into a units
  error of its own invention, and on the magnitude poison it shipped the error
  into the text 3 times out of 3 while flagging it as "a critical factual
  error". A stage that writes a correct flag and then delivers the error is
  worse than one that misses, because the flag is what makes it look like it
  worked. Full reasoning in the N9 entry; re-run the harness when a model id
  changes or the fact-check prompt is edited.
- **2026-08-22 (later — Eric's research round: batch tiers, audio tags, and
  the on-device verdict; planning only, no code)** — Four bookings, no
  behaviour changed. (1) **N12 is answered and closed: the device voice
  sounds okay and okay is not good enough**, so it rescues neither N4's
  economics nor N6's live location line; its cleanup deletion is now due.
  (2) **N13** takes over what N12 was going to do, from Eric's design: a night
  becomes a few *neighbourhood tours* rather than fourteen scattered cues —
  point the mind's eye, hold it with music, then three to five things in that
  patch of sky. The reason it is cheap is that `SkyEvent.positionPhrase`
  already enumerates the whole space of "where to look" — 49 slots — so the
  stock corpus (directions + transitions + releases ≈ 250 short clips) is
  finite and pre-renderable in the product voice. It forces N3-leftover #2
  (`ObjectKind.CONSTELLATION`), and its step 0 is checking whether
  `catalogObjects/` carries constellation membership at all. (3) **N14 —
  audio tags**, verified as real on our existing Cloud TTS path (Gemini-TTS
  honours bracketed markup in `input.text` alongside `input.prompt`; Chirp
  still reads brackets aloud, which is why the tagged text gets its own
  `ttsText` field rather than a strip-on-the-way-out). Built as an
  insert-only fourth stage whose spec is an invariant — strip the tags and
  the input must come back byte for byte — which is the only thing that makes
  a post-fact-check stage safe after N5 deleted the proofreader for exactly
  that hazard. (4) **N15 — batch APIs**, 50% on both providers: waves rather
  than runs (stages are sequential per script, independent across scripts), a
  poller because `agentRunWorker` is a 540 s trigger, and immediate kept for
  the Lab and auditions as Eric specified. The find worth remembering:
  **Cloud TTS has no batch tier at all**, so batch TTS means rendering
  through Vertex `generateContent` with `responseModalities: ['AUDIO']` on
  `gemini-3.1-flash-tts-preview` — same ADC identity, no new key, but raw PCM
  instead of MP3 and no `input.prompt`, so each register needs a second
  rendition and the render signature has to tell the two paths apart.
- **2026-08-22 (later — NSSDC is a dead host; first crawl state)** — The
  first prod crawl (tier 1+2) surfaced a poisoned source within minutes of
  running: **nssdc.gsfc.nasa.gov now 301s every path to one generic nasa.gov
  archive-status page**, so all seven solar-system objects got the same
  7,306-char homepage stored as "planet facts" (Eric caught it spot-checking
  Firestore). Cleaned up and hardened: the seven bad
  `research/{id}/sources/nssdc` docs are **deleted from prod**, the nssdc
  registry entry is disabled (`appliesTo: () => false`, kept for the record),
  and `fetch_research.mjs` gained the **mentions-the-object guard** — a page
  that never names the object by displayName/alias/designation is refused,
  which is exactly the failure shape a length check cannot see.
  **Crawl state**: killed partway through tier 2; tier 1 has wikipedia (+
  seds for Messier) in prod, tier 2 is partial through roughly "alioth".
  Resuming is one command and free for what's already fetched:
  `node tools/research/fetch_research.mjs --tier 1,2` (wikipedia + seds only
  now). **Open**: where NASA's planetary fact sheets live today —
  `science.nasa.gov/jupiter/jupiter-facts/` works but the moon/mercury
  shapes 404, so the URL scheme is not uniform; parked per Eric ("wikipedia
  is good for now"). Also noted: a collectionGroup('sources') query needs a
  single-field COLLECTION_GROUP index that doesn't exist — delete/audit by
  direct path instead, or create the index if a cross-object sources view is
  ever wanted.
- **2026-08-22 (research pre-fetch + the planets come back + Claude-5
  thinking fix)** — Three pieces.
  (1) **Sources plumbing**: the pipeline's models have no network access —
  their "research" is parametric memory — so `tools/research/
  fetch_research.mjs` fetches reference pages ONCE into
  `research/{objectId}/sources/{sourceId}` (`ResearchSourceDoc`; the
  registry in `tools/research/sources.mjs` is the configurable source set —
  wikipedia everywhere, SEDS for Messier, NASA NSSDC fact sheets for
  planets; ESA/astropixels are named future entries needing a URL-resolution
  strategy first). Deliberately slow: one global request gate, ≥2.5s between
  requests, freshness skip (--refresh-days 120). The worker renders them
  into `{{sources}}` (per-source 12k / total 30k char caps,
  `formatResearchSources`), records `researchSourceIds` on the run doc
  before spending tokens, and the researcher/fact-checker default prompts
  now rank them above model memory. Object detail page grew a Research card.
  SEDS trap: no TLS at all — plain http on purpose.
  (2) **Moon + planets restored to catalogObjects** (Eric noticed Mars
  missing): they were never in the import — N3's sources are OpenNGC/HYG —
  so N7's gate switch silently dropped them from the writable set.
  `tools/catalog/solar_system.json` now carries the engine's exact set
  (moon + 6 planets; **no Neptune — the engine doesn't plan it**, adding it
  is an engine decision), POSITIONLESS by schema rule: `raHours`/
  `decDegrees` are now optional-and-forbidden-for-MOON/PLANET (required for
  everything else) since the engine computes wanderer positions at plan
  time. 695 objects; planets are tier 1 (39 t1 now).
  (3) **Claude 5 thinking API**: Eric's first real Lab run 400'd —
  the 5-family models take `thinking:{type:'adaptive'}` +
  `output_config.effort`, not `enabled`+`budget_tokens`; pre-5 models (and
  Haiku 4.5 — a 4.5 despite its id's trailing "-5-") keep the budget shape.
  `usesAdaptiveThinking()` matches the generation segment;
  `reasoning:'none'` on a 5-family model sends an explicit
  `thinking:{type:'disabled'}` because omitting it leaves adaptive thinking
  to the model's default.
- **2026-08-21 (late — Eric's console feedback round: Lab, tiers, audition
  history, object combobox)** — Four pieces, from one feedback message.
  (1) **The Lab (`/lab`) — N10's durable experiment UI, built, with N9(a)
  inside it.** Pick object + type, then a table of experiment rows, each row
  setting model / temperature / reasoning **per pipeline stage** (the
  cross-check shape: Anthropic checks Gemini and vice versa); "Run N" fires
  them in parallel. The plumbing: `StageGenSettings` lives ON
  `PipelineStageSpec` (the N9a/N10 landing place — a run's resolved spec
  records exactly what each stage ran with), `startScriptRun` gained
  `stageSettings` (unknown stage id = refusal) and `experiment: true`, and
  an experiment run **writes no draft** — its script lands on the run doc as
  `finalText` (a new field, now written for normal runs too, since the raw
  fact-check stage output does not preserve the corrected text). The modal
  viewer shows script + per-stage settings + flags; `adoptExperimentScript`
  (new callable, boundary row added) turns a liked one into an ordinary agent
  draft — publish stays human. Reasoning maps provider-side in `llm.ts`:
  Anthropic thinking budgets (2k/8k/16k, temperature dropped when thinking —
  the API refuses both), Gemini `thinkingConfig` (budget for 2.x, level for
  3.x). Temperature rides `generationConfig` / message params only when set.
  Writer's run list hides experiment runs; RunsService limit 25→50.
  (2) **Tiers are now the 1..6 spend rank** (Eric's spec, replacing
  core/strong/deep everywhere): fame 1/2/3 (named-Messier + Moon/planets /
  well-known star-or-shape / the rest) +3 if southern-only (dec < −35°).
  Fame list is `tools/catalog/well_known.json` (curated ∪ star mag ≤ 1.5);
  distribution came out 32 t1 · 69 t2 · 484 t3 · 0 t4 · 11 t5 · 92 t6.
  Schema `tier` is now `int 1..6` — old string tiers fail the parse, so
  REBUILD + REIMPORT is mandatory with the deploy. Objects page filter shows
  labelled tiers.
  (3) **Audition history**: `previewSynthesis` writes `auditionHistory/`
  (words + every resolved setting incl. the Gemini style prompt +
  previewPath), the Audition page lists the last 30 days with on-demand
  playback via a new Storage SDK provider (`getDownloadURL` on previewPath).
  30 days is deliberate: it matches the previews/ lifecycle rule, so a row
  outlives its audio but the page says so. Rules: `auditionHistory` admin
  read.
  (4) **The object combobox** (`object-picker.component.ts`) replaces the
  688-option datalist in Writer (and is the Lab's picker): ranked typeahead
  over id / name / aliases / designations, keyboard nav. Trap for next time:
  binding `[name]` on a control that carries `ngModel` feeds the DIRECTIVE,
  not the DOM — use `[attr.name]`; and ngModel writing into plain row
  objects is invisible to signals — `touch()` republishes the rows array so
  `runnable()` recomputes. Gate, 93/93 emulator specs, 12/12 journeys (one
  new: lab.journey) green.
- **2026-08-21 (evening — two real-use bugs from Eric's phone test)** — Both
  found minutes after N6/N12 landed on the Pixel over wireless adb (which
  works from plain WSL on a home network — the GBUS block was the network,
  not WSL).
  (1) **A typed batch stacked five versions on one script id.** The id was
  `${objectId}__sleep__any__a1` for every type, so "generate all types" for
  m45 produced one script with v1–v5 and only the last type visible. Fix:
  **the TYPE is the variant segment** — `m45__sleep__any__scientific` — so a
  batch fans into N distinct scripts and re-running a type stacks versions on
  that type's id. `ScriptHead.variant` widened to 32 chars for type slugs;
  the `variant` request knob is gone from `startScriptRun` (derived from
  `tag`). Leftovers in prod from before the fix: `m45__sleep__any__a1`
  (5 stacked typed versions, one published) and the `a1` drafts on saturn /
  mars / venus — Eric to disable or delete from the console at leisure;
  regenerating writes the new per-type ids alongside.
  (2) **The 2026-08-20 walkthrough's tabled mystery solved**: the phone's
  `listScripts` was empty because a stored `tts_language=en-IN` pref (old
  voice-picker residue, no surviving UI to change it) rode every request —
  see PROGRESS §3; the key is retired. Verified live on the Pixel: 29
  scripts, 15 objects.
- **2026-08-21 (N7/N8 deployed + catalog import + N5 built)** — The rework
  went to prod: functions then hosting, and the Objects tab's first error was
  the missing rules deploy (`firestore.rules` had the catalogObjects block in
  the repo but prod had never received it — "missing or insufficient
  permissions" is a rules symptom, not an empty collection). Then the
  collection itself turned out to be empty in prod: N3's import had only ever
  run against the emulator. Eric ran `tools/catalog/import_catalog.mjs` with
  his stored credentials; verified 688 docs, m11 spot-checked. Then N5 landed
  (see the struck entry above): sleep-only three-stage chain, no variant
  knob, `tools/migrate_pipeline.mjs` for the config docs. Worth knowing: the
  prod `config/scriptPipeline` v2 was byte-identical to the old default
  (Firestore map-key order is the only diff a naive compare sees), so the
  migration deletes rather than rewrites; and inside
  `firebase emulators:exec`, `node` resolves to the CLI's bundled v20 binary
  — use an absolute node path for any script it runs.
- **2026-08-21 (N7 + N8 built — the script-console rework)** — Two commits.
  N8 first: the versions card defaults to side-by-side panes derived from the
  same `diffWords` segments (`splitPanes` is a filter whose spec is "each pane
  joins back to its source"); the word view is a toggle. Then N7, the bigger
  one — see the struck entries above for what shipped. Two traps found on the
  way: the worker's missing-object check must `update` the run doc and return
  rather than throw (a throw before the worker's try/catch escapes to
  Eventarc and is just redelivered), and Playwright's `getByText('Lyra')`
  strict-mode-collides with "Alpha Lyrae" (substring matching — use
  `{ exact: true }` when the page also renders an alias). Emulator specs that
  start runs now must seed their object via `seedCatalogObject()` in
  `testing/emulator.ts`; `packages/e2e/seed.ts` seeds four catalog rows
  (vega, moon, m42 with alias + NGC designation for the search journey,
  polaris as the silent one). Gate, both emulator suites (86/86) and 11/11
  journeys green. Not done, noted for N5: the Writer page's intro copy still
  describes the two-mode-shift pipeline — N5 rewrites that page anyway.
- **2026-08-21 (pipeline ops + the first test-generation review)** — Two prod
  fixes, then Eric's read of the first real script batches booked N5–N12.
  The Venus run stuck twice. First: `agentrunworker`'s Pub/Sub pushes were
  403ing — the recreated-service empty-IAM scar again, this time on the
  worker itself; its fix is `nightsky-admin@ → roles/run.invoker` on the
  worker service (the trigger's push identity — *not* `allUsers`, see N1's
  scar note), and the backlog redelivers by itself once granted. Second:
  Vertex 404 on `gemini-3.5-flash-lite` — regional Vertex endpoints stopped
  receiving models after the 2.5 family, so `llm.ts` now calls the **global
  endpoint**, and `listLlmModels` probes each catalog candidate with a free
  `countTokens` call before listing it, because the publisher catalog lists
  retired ghosts indistinguishable by metadata (`docs/gcp-gemini.md` has
  both traps). Review findings that drove the backlog: the proofreader
  changed nothing for either provider; Gemini runs never flag in fact-check
  while Anthropic runs do (confounded — a run's one model checks its own
  writing); tone-shifted stargazing says "find a clear patch of sky", which
  pre-rendering can never fix; and independently-generated scripts converge
  on the same openings ("Somewhere…"). Hence: N5 slims the pipeline to
  researcher → writer → fact-checker, sleep-only, no variant knob; N6 tables
  stargazing with a live-directions design sketch; N7 object-centred
  console; N8 side-by-side versions; N9 checker calibration; N10 model
  settings research; N11 differentiation; N12 on-device TTS spike.
- **2026-08-20 (cloud session — walkthrough, console theme, N3)** — Three pieces.
  (1) The phone walkthrough's items 1, 4 and 5 fixed, 2 half fixed: `ScriptCatalog`
  now distinguishes "never fetched" from "fetched and empty", which were the same
  screen and made a working download look broken; silent cues name *which* silence
  they are. The "list every known object" half of item 2 is reopened rather than
  built — it was decided at 55 objects and N3 makes it 688. (2) The console dropped
  its separate blue-grey desk theme for the night palette and Spectral/Plex Mono,
  self-hosted; token names unchanged, so it re-themes from `styles.scss` alone.
  Ember replaces the blue accent; `signal` could not be used for `.error` text
  (3.4:1 on void, and it is large-shapes-only by rule), so danger/ok are derived at
  ~7.5:1 and luminance-matched. (3) N3 built — see the entry above.

  Worth knowing for next time: **`npm run e2e` does not run in that container.**
  The emulator's Firestore-trigger registration gets a proxy denial and dies with
  `Unable to parse JSON: … "request bl"…` — that is the egress proxy's "request
  blocked" reply being parsed as JSON, not a bug in the suite. `npm run gate` is
  fine. The Angular CLI also needs Node ≥22.22.3 and the image ships 22.22.2.

- **2026-08-18 (brand + N1/N2 + app un-park, evening)** — The name is settled:
  **Strange Seas** (research/brand.md is the record — collision research came
  back clean; canvas board rebuilt in `research/design-canvas/`, published as
  an artifact). Display-name rename landed everywhere user-visible; launcher +
  notification icons are now the crescent mark (the four-pointed star is
  gone). N1 code fix + regression spec landed; N2 move done. `:app` **builds
  green again** end to end — the "does not build" state was stale-checkout
  Gradle residue, not source (PROGRESS.md top has the story). Journeys still
  need a device: this WSL lost `/dev/kvm` in a Windows restart, so the AVD
  can't boot; `APP_PARKED` stays 1 until they pass on hardware. Two design
  questions parked for Eric in research/brand.md §Open questions (in-app
  theme pass timing; epigraph placement). The §3 grants remain the one
  deploy-gating human step.

- **2026-08-18 (prod bring-up + ops)** — First real deploy shook out three
  things. (1) `compute.googleapis.com` had been disabled (cause unknown; audit
  log not yet checked), which 403'd every gen2 function deploy and deleted the
  Cloud Run services under 11 admin functions — re-enabled, redeployed, all 17
  ACTIVE. (2) `nightsky-admin@` did not exist; created, but the §3 grants
  remain unrun — masked by (3), the `setGlobalOptions` ESM ordering bug (Next
  up N1), which also strips the `maxInstances: 4` cap. (4) Eric ran
  `tools/migrate_corpus.mjs` against prod (verified: `v1` pointers on head
  docs; scripts page shows `live`, Health panel clean) and set the 30-day
  `previews/` lifecycle rule — §10 is now green except the grants.
  Also settled: every endpoint in both codebases is already `onCall` (the one
  exception, `agentRunWorker`, is a Firestore trigger by design), closing the
  onRequest question from Eric's feedback; decisions 16–17 record the
  app-backend move and the catalog-importer approach.

- **2026-08-18 (M13–M17 built)** — All five milestones landed, one commit each,
  gate + admin emulator suite green throughout; the new scriptgen e2e journey
  (Pipeline defaults → Writer "Generate all types" on m42 → 5 typed runs done)
  passes with the other eight. Worth knowing: the run doc now carries its
  resolved `PipelineSpec` whole — that, not the config doc, is the provenance
  record; `promptVersion` values are `pipeline@v{N}`, `default@v1`, or
  `request-override` (version 0 marks an override spec). The per-run pipeline
  override is API-only by design; the Writer's textarea covers the common
  one-run disagreement. `scriptwriter.md` is gone — the house style lives in
  `DEFAULT_PIPELINE.overallPrompt`. Batch runs write variant from
  `config/scriptgen` (seed 'a1'), so batch drafts land on the same script ids
  run after run, stacking versions, which is what the review diff wants.

- **2026-08-18 (planning, M13–M17)** — Console merged to `main`; `:app` parked
  (top of `PROGRESS.md`). Eric set the scriptgen design goals: functions-only
  model calls (never the frontend), provider + model chosen per call, models
  enumerated by a function and rendered into the UI, the stage-prompt series
  editable with sensible defaults, script *types* (~5–10, spanning set unknown
  and expected to grow), and a workflow of "type M4, accept defaults, go".
  The Gemini auth contradiction is resolved in favour of `docs/gcp-gemini.md`:
  **Vertex AI via ADC on `nightsky-admin@`**, decision 13 below. Probed today
  with local ADC + `x-goog-user-project`: the Vertex publisher-models list
  returns the real catalog (26 gemini entries), so enumeration needs no curated
  fallback — and `gemini-flash-latest` (the shipped `MODEL_CHOICES` default) is
  an AI-Studio-only alias that does not exist on Vertex, which makes M14 a
  correctness fix, not polish. Work planned as M13–M17, one commit per
  milestone, this ledger updated in each.

- **2026-08-17 (M12)** — Eric answered the remaining questions (§3.9-12) and
  green-lit cluster resolution in the phone path since the app isn't live:
  `functions/` `synthesize` now takes `voiceParams: { cluster: "deep-field" }`
  as an alternative to explicit params — resolved from `voiceClusters/` at
  request time, refusing a register mixed with explicit knobs (the server owns
  the mapping) and failing precondition on an unseeded register. Gemini
  clusters carry free prompt text, so `VoiceRequest` gained `promptOverride`
  and the render signature carries `promptHash` (16 hex of SHA-256) instead of
  a style name — the emulator spec proves the cluster NAME never appears in
  `rendered` and that a remap changes the signature (the cache-invalidation
  story from PROGRESS §2). `listClusters` (default codebase, any signed-in
  caller) returns id/label/description and deliberately not the mapping.
  App-side work (settings UI naming registers instead of voices) is the phone's
  to do whenever; both paths coexist until then.

- **2026-08-17 (M11)** — **Phase 5 done — all milestones complete.**
  `startScriptRun` creates `agentRuns/{runId}` (object must be in the catalog or
  no tokens are spent) and returns; the `agentRunWorker` Firestore trigger runs
  researcher → writer → fact-checker → proofreader → tone-shift ×2, updating the
  doc stage by stage. The fact-checker gets the catalog row and replies in a
  CORRECTED SCRIPT / FLAGS format (`parseFactCheck` is lenient — a malformed
  reply keeps the script and drops no work); its flags surface on the run and in
  the Writer UI. Output: two agent-authored DRAFTS
  (`{object}__{mode}__any__{variant}`, default variant `a1` to stay clear of
  hand-written `01`), created disabled if new — the emulator spec proves nothing
  gets published and the v1→v2 pointer chain holds for agent drafts. Stage
  prompts live in `admin-functions/src/prompts.ts` (`PROMPT_VERSION`, recorded
  on every run + version); the overall prompt is
  `packages/admin-frontend/public/prompts/scriptwriter.md`, prefilled into the
  Writer page's textarea and recorded verbatim on the run. LLMs:
  `@anthropic-ai/sdk` (default `claude-opus-5`) + Gemini REST behind one
  interface; secrets `ANTHROPIC_API_KEY` / `GEMINI_API_KEY`; emulator fixture
  answers instead so no test spends. The Gemini model id in `MODEL_CHOICES`
  (`gemini-flash-latest`) should be verified against Google's current catalogue
  (§11). The boundary export-set assertion now allowlists `agentRunWorker` (a
  trigger, not a callable).
- **2026-08-17 (M10)** — **Phase 4 done.** `functions/src/metering.ts`:
  synthesize now meters usage/{uid}/months + /days by atomic increments AFTER a
  successful synthesis (a failed request is never billed; metering failures
  fail-open with a log — narration at 2am must not break on an observability
  write). `scriptsTouched` arrayUnion on the month doc feeds the corpus-fraction
  signal. This is the recording half of launch blocker 5; the enforcement
  ceiling still needs building and will read these docs. Spend panel: per-user
  rows (month chars/requests/cost, last month, today, corpus %, audition-today),
  warnings from `config/limits` (`monthlyBudgetWarnUsd`, `perUserMonthlyWarnUsd`
  — warn-only, since GCP has no real billing cap), and the audition cap edited
  in the same card via `updateConfigLimits` (audited). firestore.rules gained
  collection-group read rules for months/days (a collectionGroup query
  authorizes against the group pattern, not the parent path — the per-path rules
  alone don't admit it), with rules-spec proof.
- **2026-08-17 (M9)** — **Phase 3 done.** `previewSynthesis` (admin codebase
  only): script-or-raw text × cluster-or-explicit params, optional style-prompt
  override; characters are reserved against the per-admin daily cap in a
  transaction BEFORE synthesis (`config/limits .auditionDailyChars`, default
  100k); the mp3 is archived best-effort to `previews/{uid}/…` (storage.rules:
  admin read, no client writes; a missing prod bucket doesn't eat the audio —
  previewPath comes back null); every call audits its resolved parameters. TTS
  code is a deliberate minimal duplicate of functions/providers.ts (separate
  codebase = separate identity; sharing would couple what the split decouples),
  with the same `FUNCTIONS_EMULATOR` fixture so no test can spend money. The
  Audition page renders a scripts × registers matrix of players (the bulk
  comparison the Gemini-vs-Chirp test needed), sequential calls, cost +
  remaining-cap readouts. Storage emulator added to both firebase configs (dev
  9299 / e2e 9599). Still needed in prod before this works there: enable
  Storage + lifecycle rule (§10).
- **2026-08-17 (M8)** — Voice clusters: `VoiceCluster` schema (gemini needs
  `promptText` — its only control; chirp gets `speakingRate`),
  `upsertVoiceCluster` keeps the replaced value in a timestamp-keyed history
  subcollection, the Voices page edits all four registers with a cache-orphan
  confirm (estimate = enabled+published script count × per-device cost) and a
  history disclosure. `tools/seed_clusters.mjs` seeds starting values (prompts
  from the winning listening-test presets; voices Charon/Leda/Orus/Aoede as
  retune-by-ear defaults) and never overwrites tuning. Emulator-spec boilerplate
  factored into `src/testing/emulator.ts`. NOT yet done: `functions/`
  `synthesize` still takes explicit voiceParams — cluster resolution in the
  phone path is deliberately left out pending Eric's answer (§11.2).
- **2026-08-17 (M7)** — **Phase 2 done**; the python dry-run is retired as "the
  only check" (CLAUDE.md updated). `./gradlew :sky:exportCatalog` writes
  `packages/schema/src/catalog.json` (55 objects, generated-but-committed,
  hand-rolled JSON — no serialization plugin); `@nightsky/schema` re-exports it
  typed as `CATALOG`/`CATALOG_BY_ID` for both the console and the future
  fact-checker. The Health panel computes: silent objects (no published+enabled
  script with mode sleep|any — mode:any counts for sleep), orphaned scripts,
  stale drafts (>7 days), never published, plus a coverage table.
  `computeHealth()` is pure and heavily spec'd. `tools/export_scripts.mjs`
  mirrors published scripts → `content/scripts/` (verified round-trip against
  the emulator; reports strays, never deletes; skips the seeder-generated
  `preview` doc; `--out=` for dry runs).
- **2026-08-17 (M6)** — Scripts UI complete: list with mode/tag filters and
  client-side full-text search (reaches script bodies), per-row state (live /
  draft ahead / never published / disabled / unmigrated), a New-script page
  composing ids by the `object__mode__kind__variant` convention, and the editor
  — front-matter form (its save says "never re-bills a device"), monospace body
  with char count + rough cost (`cost.ts` — pricing constants are ballpark,
  confirm, §11), versions with published/draft markers, word-level diff
  (`diff.ts`, in-repo LCS), publish with a re-synthesis confirm that saves a
  dirty body first, and rollback as "publish this version". e2e now includes an
  edit→draft→publish journey asserting the revision moves (seed writes versioned
  heads). 8/8 journeys, gate green.
- **2026-08-17 (M5)** — Versioned corpus model live: `createScript` /
  `saveDraft` / `publishScript` / `rollbackScript` / `updateScriptMetadata` /
  `setScriptEnabled`, all transactional, all audited, all in the boundary table.
  Decisions made while building: a new script is created `enabled: false`
  (invisible to listScripts) and first publish flips it true; AFTER that,
  `enabled` belongs to setScriptEnabled alone — a deliberate disable survives a
  publish (tested). Version doc ids are `v1`, `v2`, …; the forward pointer is
  written by the callable creating v(n+1). `saveDraft` on an unmigrated head
  fails with a pointer at `tools/migrate_corpus.mjs`, which was verified against
  the emulator over the real 27-doc corpus (26 scripts + the special `preview`
  doc — schema now allows empty objectId and a 'preview' tag for exactly that
  one). The lifecycle emulator spec's core assertion: metadata edits never move
  `revision`. Migration has NOT run against prod yet (§10 step 6).
- **2026-08-17 (M4)** — Playwright journeys land; **phase 1 is done**: a
  non-admin cannot reach a route or invoke a callable, and tests prove it at
  every layer. `scripts/e2e.sh` owns the stack on e2e-only ports
  (`firebase.e2e.json`: auth 9199 / functions 5101 / firestore 8180); personas
  ADMIN + INTRUDER seeded by `packages/e2e/seed.ts` with fixed uids. The
  intruder journey checks routes → locked screen, a raw callable from the
  browser → PERMISSION_DENIED, a raw Firestore REST read → 403. The sign-in
  page's dev block became an email+password form (prefilled with the test-admin
  creds) so journeys sign in as any persona through the real UI. 7/7 green.
- **2026-08-17 (M3)** — Angular 22 console (`packages/admin-frontend`, package
  `@nightsky/console`) landed: sign-in page (Google + emulator test user — the
  auth emulator can't do OAuth, same as the phone), `adminGuard` (waits out
  'resolving' rather than flashing a verdict), shell with nav, read-only scripts
  list live from Firestore via `CorpusService` (rows deliberately tolerant of
  pre-migration head docs). Session state is the pure `sessionStateOf()` so the
  decision table specs without firebase; pages spec against class stubs holding
  signals (hubbub pattern). Hosting config added to firebase.json (site
  `narrated-night-sky-admin` — must be created before first deploy, §10). Dev
  loop: `firebase emulators:start` + `npm start` + sign in as test user +
  `node tools/bootstrap_admin.mjs test-admin@example.com --emulator`.
- **2026-08-17 (M2)** — Admin codebase landed: `setAdminGrant` behind the
  three-step boundary (`guards.ts`: auth → claim → zod parse → grant re-read on
  writes; that order is what makes the boundary spec pure-unit).
  `firestore.rules` now allows admin reads on the console collections, writes
  stay `if false` for everyone — proven by `rules.emulator.spec.ts` (44 cases)
  and `callables.emulator.spec.ts` (grant/revoke/stale-claim/self-revoke).
  `tools/bootstrap_admin.mjs` is the first-grant/recovery path. Both emulator
  suites share root `firebase.json`, so each `test:emulator` script builds BOTH
  codebases first (the emulator loads every codebase in the config). Deploy
  predeploy for the admin codebase uses root `node_modules/.bin/{tsc,esbuild}`
  directly — the dash/npm trap from PROGRESS §4 — and esbuild-bundles
  `@nightsky/schema`+zod into `lib/index.js` so cloud `npm install` only needs
  firebase-admin/functions (the hubbub trick for workspace deps). Firestore
  refuses explicit `undefined` field values — audit snapshots are dropped when
  absent, not written as undefined.

- **2026-08-17 (M1)** — Workspace root + `@nightsky/schema` landed. Schemas so
  far: common vocabulary, `AdminGrant`/`SetAdminGrantRequest`, `AuditEntry`,
  `ScriptHead`/`ScriptVersion` (timestamps are ISO strings written by callables
  — no serverTimestamp sentinel, see `common.ts` header). Root `gate` runs
  schema build+tests+spec-typecheck and `functions/` unit tests; extend it as
  packages land. npm's allow-scripts feature is active — new deps with install
  scripts need an `allowScripts` entry in the root package.json.
- **2026-08-17** — Plan reviewed by Eric; all open questions answered and folded
  into §3. Branch created. Nothing built yet.

---

## 2. What this is

One authenticated web app, reachable by a handful of named people (today: one,
Eric), that owns everything about the corpus that is currently a python script,
a text editor, or nothing at all: script authoring with
versions/publish/rollback, voice-cluster mapping, one-off TTS audition, spend
monitoring, and the scriptwriting agents.

**It is the highest-privilege surface in the system.** The phone app
deliberately cannot ask for arbitrary speech (it requests a script _id_, never
text — `PROGRESS.md` §2). The audition endpoint breaks that rule on purpose, for
admins only. That is why authorization (M2) comes before anything worth locking.

Not a general admin panel for the Android app, not user support tooling, and not
a place where a change reaches a listener without a human pressing publish.

---

## 3. Decisions (settled — do not re-litigate without Eric)

All previously-open questions have been answered by Eric (2026-08-17):

1. **Firestore is the source of truth for script text.** `tools/seed_scripts.py`
   becomes import-only (run once as migration). A new export tool writes
   published versions back to `content/scripts/` so git holds a readable mirror
   (M7).
   *Extended 2026-08-22 to the voice clusters.* `tools/export_clusters.mjs`
   mirrors `voiceClusters/` into `content/voice-clusters.json` for the same
   reason and with the same direction of travel: Firestore stays authoritative,
   git holds the history. The clusters earn it — four documents, tuned by ear
   over whole evenings, recorded nowhere else, and not re-derivable, since the
   point of a register is that it *sounded* right. Deliberately **not** a
   restore tool: writing them back is `upsertVoiceCluster`'s job, which
   validates and audit-logs, and a script that bypassed both would be the
   quickest way to put a malformed cluster into prod.
2. **Keep `nextVersionId`.** Both pointers on version docs. The forward pointer
   is written exactly once — by the callable that creates version N+1 — onto
   version N. That is the single sanctioned exception to version-doc
   immutability; the _text_ of a version never changes.
3. **No rules generation from zod; no client writes to Firestore, ever.** Every
   mutation goes through a callable that validates with zod. `firestore.rules`
   stays hand-written and tiny: admins read admin collections, nobody writes
   anything.
4. **Audition spend is tracked separately but it is all one budget** (Eric's
   credit card). Both numbers need warning thresholds surfaced in the console
   (M10).
5. **Scriptwriting prompts and model selection live in the Angular UI.** The
   overall prompt is a markdown file in the repo, built into the app, pre-filled
   into an editable textarea before each run. Model dropdown seeded with
   reasonable current values (Claude + Gemini); API keys are function secrets
   (`ANTHROPIC_API_KEY`, `GEMINI_API_KEY`). Check current model ids against the
   claude-api reference when building M11 — do not trust memory.
   *Amended 2026-08-18 by decisions 13–15: Gemini loses its key (Vertex + ADC),
   the model dropdown becomes live enumeration, and the stage prompts move from
   repo markdown to editable config. The invariants stand: models are called
   only from functions, and the run doc records exactly what was sent.*
6. **Directory is `packages/admin-frontend`**, package name `@nightsky/console`.
7. **npm workspace root next to the Gradle root is fine.** `functions/` stays
   where it is (not a workspace member) — the asymmetry with
   `packages/admin-functions` is accepted.
8. **One boolean claim.** `admin: true`, no `roles[]` — one admin today, maybe
   two someday. Role granularity is explicitly deferred and probably never
   needed.

Settled in review on 2026-08-17 (moved here from §11):

9. **Spend warnings are a console banner only** for now; a more interruptive
   alert (email/push) is a follow-up, not part of this build.
10. **The app names a register; the server resolves it — implemented.** Since
    the app is not live yet, `functions/` `synthesize` now accepts
    `voiceParams: { cluster: "far-country" }` (the four evocative names are the
    app-facing vocabulary), resolves the console-tuned mapping server-side, and
    computes the render signature from the RESOLVED values — a free-prompt
    cluster contributes a `promptHash`, and the cluster name never reaches the
    cache key (tested). `listClusters` returns id/label/description only. The
    explicit voiceParams path still works; the phone app switches to registers
    whenever its settings UI is reworked.
11. **No CI.** Solo dev; the discipline is "run `npm run gate` before
    committing" (now written into CLAUDE.md). Revisit if a second contributor
    appears.
12. **Model ids and pricing constants are knobs, acknowledged as approximate:**
    the Writer dropdown (`MODEL_CHOICES` in `writer.page.ts`) and the $30/1M
    TTS pricing (`cost.ts`, `metering.ts`) get refined over time rather than
    blocking anything. *The dropdown half is superseded by decision 14 (M14):
    enumeration replaces the constant.*

Settled 2026-08-18 (Eric's scriptgen design pass):

13. **Gemini is called through Vertex AI with ADC — no API key.** The admin
    codebase runs as `nightsky-admin@` (`serviceAccount` in
    `setGlobalOptions`), auth is `GoogleAuth` with the cloud-platform scope —
    the exact shape `functions/src/providers.ts` already uses for TTS. Why:
    no new secret to store or rotate; `aiplatform.googleapis.com` is already
    enabled; Vertex prompts are never training data (the corpus is the
    product); agent spend and narration spend are attributed to different
    identities; and `docs/gcp-gemini.md` + `tools/check_gemini_credentials.py`
    already describe and verify exactly this path. Anthropic stays on
    `ANTHROPIC_API_KEY` — there is no keyless option there. The GCP side
    (create the SA, three project roles, two grants to Eric) is
    `docs/gcp-gemini.md` §3, on the needs-a-human list.
14. **Models are enumerated, not hardcoded.** `listLlmModels` (admin callable)
    asks Anthropic (`GET /v1/models`) and Vertex (publisher models list,
    filtered to text-capable `gemini-*`) and the Writer UI renders what comes
    back, with the custom field kept as the escape hatch. Verified live
    2026-08-18: the Vertex list works under plain ADC and the old hardcoded
    default `gemini-flash-latest` is not a Vertex model id.
15. **Script types and stage prompts are data, not code.** Types live in
    `scriptTypes/{typeId}` (label, description, per-type prompt addendum,
    enabled) — seeded with the current four registers plus `artistic`, edited
    in the console, spanning set deliberately open (Eric expects 5–10 and does
    not yet know them). The stage-prompt chain and the overall prompt live in
    `config/scriptPipeline`, editable in a Pipeline panel; a run records the
    resolved spec it actually used. The chain is linear and editable; the
    sleep/stargazing fork at the end is structural (mode is a hard filter —
    every object needs a sleep script) and its two prompts are editable too.
    `ScriptTag` relaxes from enum to validated slug so a new type is a
    console action, not a schema deploy — sanctioned by the parked-app state;
    `tag` stays the wire name, "type" is the UI word.

16. **`functions/` moves to `packages/app-backend`** (Eric, 2026-08-18) —
    amends the second half of decision 7 (which kept it outside the
    workspace). It becomes a workspace member like `admin-functions`; the
    deployed codebase name stays `default` so the move is a pure repo rename
    with zero prod churn. Work item: §1 Next up N2.

17. **The catalog grows by importer, not dictation** (Eric, 2026-08-18).
    A general import process seeds the big list from canonical datasets —
    Messier (110), Caldwell (109), IAU named stars (magnitude-filtered, ~450
    candidates), the 88 constellations, and a hand-curated asterism seed list
    (~20–30; no canonical registry exists). The long tail — a new comet, an
    NGC pick like Caroline's Rose (NGC 7789) — stays hand-written, which
    matches how rarely it happens. Unnamed stars are excluded outright.
    Design questions deferred to build time: §1 Next up N3.

18. **Prompts live in code; Firestore records what ran** (Eric, 2026-08-22).
    This narrows decision 15 rather than reversing it. The pipeline stays *data*
    at runtime — a run resolves a spec, records it, and executes what it
    recorded — but the place a prompt is *edited* is `DEFAULT_PIPELINE` in the
    schema package, and the change trail is GitHub's, not a Firestore document
    history nobody will read. Eric's workflow is: try wordings in the Lab and
    the Audition panel, then land the winner in code. So `config/scriptPipeline`
    is no longer the intended editing surface, and it does not exist in prod
    today — the built-in default is what runs, which is now the wanted state
    rather than an accident.
    - **The snapshot obligation this creates was already met**, and nothing had
      to be built for it: `resolvePipeline` stamps the resolved spec whole onto
      every run doc, and `previewSynthesis` writes the resolved style prompt
      into `auditionHistory/`. Both are debugging records of *what actually
      ran*, which is exactly the thing git cannot tell you.
    - Consequence to watch: the console's Pipeline panel can still save a
      `config/scriptPipeline` doc, and if anyone ever does, prod silently stops
      tracking the code. Leave it — it is the escape hatch for a live
      emergency — but a saved config is now a thing to notice and delete, and
      `tools/migrate_pipeline.mjs` already knows how.
19. **`gemini-3.7-flash` is the default model for every text stage** — research,
    writing and fact-check (Eric, 2026-08-22; `config/scriptgen` updated the
    same day, replacing `gemini-3.5-flash-lite`). Sonnet 5 is a little more
    poetic in places and costs about 50% more, and this first pass over the
    corpus has exactly one listener. The reasoning is explicitly provisional:
    *spend more on better scripts if people actually use this.* Two things
    support the choice rather than just the price — N9b found this model
    catching 9 poisons of 9 and returning clean scripts byte-identical, and
    keeping one model across research and writing keeps the notes and the prose
    consistent with each other. Open and Eric's to run: default versus high
    thinking on the writer stage.
    - **The fact-checker's precision is register-aware now (2026-08-22).** Eric's
      report from the first real runs: it kept "correcting" *"about three
      thousand light years"* to 3,200 — true statements rewritten for
      precision, which costs the script its voice and buys no truth. The stage
      was not misfiring; its prompt drew no line between *false* and
      *imprecise*. It now says so explicitly, and splits by `{{type}}`: dreamy
      and artistic take any figure that is true when rounded, while scientific,
      informative and historical hold numbers, dates and names to the sources
      (an unknown register defaults to the precise group). The invariant it
      keeps is the one worth keeping — a wrong order of magnitude read to a
      trusting listener is still the worst failure this pipeline can produce.
      **Not** solved by deleting the stage: that would mean saving a
      `config/scriptPipeline` doc, which is exactly the trap decision 18 warns
      about, and it would drop the only guard on the product's core claim to
      save a few tokens.
    - N9(a), the Anthropic-checks-Gemini cross-check, is **dropped**. It was
      booked to disentangle a confound — that a run's one model checked its own
      writing — and N9b dissolved the confound instead: the checker
      demonstrably reads the fetched sources rather than its own memory, so
      whose writing it is checking matters much less than whether the sources
      are in front of it. The per-stage override it produced stays; it is how
      the Lab works.

20. **Google's APIs are called over REST, not through `@google/genai`** — for
    the synchronous paths (Eric raised it 2026-08-22; until then it was
    inertia from `llm.ts`, never an argued choice). **Revisit at N15**, which
    is the one place the balance plausibly tips.
    - The case for the SDK is that a client absorbs API drift. The drift this
      project actually suffers is not that kind. `gemini-flash-latest` was an
      AI-Studio-only alias Vertex never served (fixed by enumeration);
      regional endpoints stopped receiving models after 2.5 (fixed by pinning
      `locations/global`); Claude 5 changed the thinking-parameter shape;
      Gemini 3 swapped `thinkingBudget` for `thinkingLevel`. Model ids,
      endpoints and per-family parameter shapes churn constantly — the
      `generateContent` wire format itself has been stable. A version bump
      tracks the second; **enumeration and never storing a model id** are what
      handle the first, and they are already in place.
    - The N16 bug is the evidence, not a counterexample. `systemInstruction`
      is a valid field that these TTS models reject server-side; a client
      library has no per-model validation table and would have sent it and
      taken the same 400. Eric's own SDK sketch (N16, above) sets exactly that
      field — following it more closely would have reached the same failure
      sooner. Of the five things that went wrong on that path, the SDK would
      have prevented one (`role: 'user'`, via the `contents: "text"`
      shorthand), and that one was in a throwaway probe rather than in code.
    - Two small real costs: `@google/genai@2.18.0` wants
      `google-auth-library@^10` where the functions are on `^9`, and it pulls
      `protobufjs` and `ws` into a bundle that externalises four packages and
      cold-starts on every audition.
    - **Why N15 is the revisit.** Batch is not one REST call — it is a
      `BatchPredictionJob` with JSONL staged in GCS and a poller, which is
      exactly the choreography worth not hand-rolling. Its Vertex batch surface
      is unverified; check before committing to it.
    - Either way the swap stays cheap, and that is the thing to preserve:
      `geminiRequestBody` and `vertexTtsBody` are pure, exported and spec'd, so
      whatever builds the request, the shape stays pinned.

21. **`gemini-3.1-flash-tts-preview` is the product TTS model, with an
    automatic fall back to 2.5 on a refusal** (Eric, 2026-08-22, after
    listening to the N16 comparison: *when it works, 3.1 is clearly better*).
    - **Cloud TTS serves 3.1 directly** — probed the same day: same
      `input.prompt`, same MP3 out, same prebuilt voice names. So this is a
      one-constant switch on the existing live path, **not** a migration to the
      Vertex `generateContent` path, which stays what it is: the pre-render's
      batch tier (N15/N16). `gemini-3.1-flash-tts` and `gemini-3-flash-tts`
      are both "not supported" — the `-preview` id is the only one that
      answers.
    - **The fallback is not optional, because 3.1 refuses.** 17 of 24 renders
      of a real 991-char script against 24 of 24 on 2.5. On this path a refused
      cue is someone lying in the dark waiting for narration that never
      arrives, so `gemini()` detects *that* refusal specifically — via
      `isContentRefusal`, matched on the classifier's wording, never on a bare
      400, so a malformed request still fails loudly — and re-renders in 2.5.
      The signature records **the model that actually spoke**, or a fallback
      render caches under the 3.1 key and the phone keeps serving the 2.5 clip
      after the refusal stops happening.
    - **The audition path deliberately has no fallback.** It exists to tell
      Eric what a voice and a prompt really do; a refusal quietly answered in
      another model hides the finding he is auditioning for.
    - **No model picker on the Voices page**, and this is the reason to keep
      saying no to one: CLAUDE.md's rule is that a model id is never named in
      the app or in a stored setting — a role resolves to a model server-side,
      the way voices already do. `-preview` in this id is exactly the hazard
      the rule exists for. The id lives in `app-backend/src/providers.ts`,
      its hand-kept twin in `admin-functions/src/tts.ts`, and the CLI cache-key
      helper in `tools/lib/firestore-cli.mjs` (verified against `app-backend`
      by `tools/corpus-cli.emulator.spec.mjs`), and nowhere else.
    - **Refusals are logged where they can be acted on** (`ttsFallbacks/`,
      2026-08-22). The fallback is invisible by design — the listener hears a
      cue — so without a record nothing would ever tell Eric which wording the
      classifier declined. `synthesize` writes one doc per (script, voice,
      style) with a count and a timestamp, and Health lists them under
      **Refused renders**, linked to the script. No script text in the log:
      `listScripts`'s no-text rule is absolute and a log is not the place to
      reopen it — the id is enough to find the words. The write goes through
      `recordFallbackSafely`, which never throws, for the same reason
      `meterSafely` doesn't: a logging hiccup must not cost someone their
      narration at 2am.
    - Switching the default invalidates every cached clip, since `model` is
      part of the render signature. That is correct and was already designed
      for; it just means the first night after deploy re-renders.
22. **Built-in OAuth 2.1 MCP server on the admin console, plus a durable
    Cloud Storage render cache under `renders/`** (Eric, 2026-12-22, #37,
    advancing #7).
    - **Why built-in OAuth 2.1 instead of raw Firebase ID tokens:** Standard
      MCP clients (Claude, Cursor, etc.) discover OAuth via RFC 9728 / RFC 8414
      and Dynamic Client Registration (RFC 7591) with PKCE `S256`. Routing
      `/.well-known/oauth-*`, `/oauth/register`, `/oauth/token`, `/oauth/revoke`,
      and `/mcp` through Firebase Hosting rewrites to `mcpServer` while keeping
      `/oauth/authorize` in the Angular console reuses the existing Firebase
      Admin Google sign-in and avoids standing up a second auth system. The
      console management route lives at `/mcp-console` so browser reloads never
      collide with the `/mcp` Hosting rewrite.
    - **Security boundary:** Sensitive OAuth state (`oauthClients`, `oauthCodes`,
      `oauthTokens` — hashed only) is denied to all browser clients in
      `firestore.rules`; `oauthGrants` exposes safe display metadata only. Every
      token exchange, refresh, and MCP tool call re-checks `adminGrants/{uid}`
      (`requireLiveGrant`) so revoking an admin or grant takes effect immediately.
    - **Full admin script permissions via shared ops:** MCP tools share the
      exact transactional helpers in `scripts.ts` (preserving the revision trap
      and `nextVersionId` chain), stamp `authorKind: 'agent'` on versions, and
      write `via: 'mcp'` + `oauthClientId` into `auditLog`.
    - **Durable render cache (`renders/{scriptId}/{textHash}_{voiceKey}.mp3`):**
      Keyed on the SHA-256 of the text and the resolved voice signature (never
      the cluster name), duplicated cleanly between `app-backend` and
      `admin-functions` to keep the codebase split intact. `app-backend`
      `synthesize` checks Storage first and fails open on read/write-through
      errors (never caching a 2.5 fallback under a 3.1 key); `admin-functions`
      indexes renders in `ttsRenders/` and drives batch jobs via `renderJobs/`
      behind `config/limits.renderDailyChars`.
23. **Deploy-only GitHub Actions workflow on `main` deploying all Firebase
    targets, plus an isolated functions packaging dry-run in `npm run gate`**
    (Eric, 2026-12-22, #39, ported from `mossgoblin` / `claude-skills`).
    - Every merge to `main` (and `workflow_dispatch`) runs
      `.github/workflows/deploy.yml` → `scripts/deploy.sh`, deploying
      `firestore:rules,storage`, both Functions codebases (`default` and
      `admin`), and `hosting` in order via a `FIREBASE_SERVICE_ACCOUNT` JSON
      secret (skipping cleanly until configured).
    - Both `packages/admin-functions/package.json` and
      `packages/app-backend/package.json` declare **no `devDependencies`**
      (build/test tools live in the root `package.json`), and
      `scripts/build-admin-functions.mjs` is the single esbuild source of truth
      shared by local builds and `firebase.json` `predeploy`.
    - `scripts/deploy-functions.sh --dry-run` runs inside `npm run gate` to
      stage both functions codebases outside the workspace, run
      `npm install --omit=dev`, import their built entry points, and verify
      exports before committing.
    - Before deploying functions, `scripts/deploy.sh` checks `ANTHROPIC_API_KEY`
      via metadata-only `firebase functions:secrets:get` (never accessing
      plaintext). If no `ENABLED` version exists, it emits a non-fatal warning,
      skips `functions:admin` (which binds `defineSecret('ANTHROPIC_API_KEY')`),
      and still deploys `firestore:rules`, `storage`, `functions:default`, and
      `hosting`.
24. **Direct-Firestore cloud agent CLIs and decoupled skills for scriptwriting
    vs. TTS prerendering** (Eric, 2026-12-22, #43).
    - **Why alongside `/mcp` (Decision 22):** Hosted cloud agent sandboxes
      (Antigravity Remote Agents) do not yet attach custom remote MCP servers in
      the UI. Rather than blocking mobile/cloud Gemini scriptwriting bake-offs
      behind a local workstation, cloud sessions use a least-privilege
      Firestore-only service account (`roles/datastore.user`) supplied via
      `FIREBASE_SERVICE_ACCOUNT_JSON` (raw or base64 JSON, loaded in memory via
      `cert()`).
    - **Accepted tradeoff:** Because Admin SDK credentials bypass
      `firestore.rules` across all collections, all cloud agent writes go
      through schema-validated CLI wrappers (`tools/corpus-scripts.mjs` and
      `tools/corpus-renders.mjs`) that enforce the same transactional version
      chain, `revision` bump, and `auditLog` invariants as `scripts.ts` and
      `renders.ts`.
    - **Strict separation of scriptwriting and TTS caching:** Scriptwriting
      (`tools/corpus-scripts.mjs` + `.agents/skills/strange-seas-scriptwriter`)
      has zero TTS or `renderJobs/` capability and keeps every new take
      unpublished (`enabled: false, publishedVersionId: null`) so parallel
      Gemini subagents can write side-by-side comparison variants (e.g.
      `dreamy-gemini`) against Claude's scripts with zero TTS spend. Audio
      prerendering lives in a separate CLI (`tools/corpus-renders.mjs`) and
      skill (`.agents/skills/strange-seas-tts-cache`) that only queues
      published scripts into `renderJobs/` after a `--dry-run` preview.
    - Verified via `tools/corpus-cli.emulator.spec.mjs` against the Firestore
      emulator (run directly rather than inside `npm run gate` / `test:emulator`).

Plus the load-bearing decisions carried from the draft:

- **A second functions codebase** (`packages/admin-functions`, codebase `admin`
  in `firebase.json`): separate service account (audition + storage + AI access
  never granted to the app's `synthesize`), separate deploy cadence, separate
  App Check posture, separate min-instances.
- **Reads direct, writes through callables.** The console reads Firestore
  directly (rules gate on the admin claim) so lists stay live; every mutation is
  a zod-validated admin callable.
- **The revision trap** (§6) — `revision` means _the words changed_, and only
  the publish callable may write it.
- **Skip Algolia/Typesense.** Full-text search is client-side over the loaded
  corpus; revisit above ~5k scripts or 20 MB.

---

## 4. Conventions, borrowed from hubbub-club (`~/code/hubbub-club`)

Copy the shapes, not the code. Verified against the actual repo:

| Convention                        | What it means here                                                                                                                                                                                                      |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| npm workspaces monorepo           | root `package.json`, `workspaces: ["packages/*"]`                                                                                                                                                                       |
| `@nightsky/schema`                | zod v4 in exactly one place, `tsc` build to `dist`, imported by console and functions; types never redeclared                                                                                                           |
| Angular v22, standalone, zoneless | signals, inline `template:`, `@if`/`@for`/`@switch`/`@empty`, no zone.js, no NgModules                                                                                                                                  |
| Flat `src/app/`                   | `thing.page.ts`, `thing.component.ts`, `thing.service.ts`, co-located `.spec.ts`                                                                                                                                        |
| Firebase via InjectionTokens      | `firebase.providers.ts` returning tokens for app/auth/functions/firestore/storage; emulator wiring behind `isDevMode()`; ports in `emulator-ports.ts` with an `emulator-ports.e2e.ts` fileReplacement for the e2e build |
| Typed `BackendService`            | one class wrapping `httpsCallable`, req/res types from `@nightsky/schema`                                                                                                                                               |
| vitest everywhere                 | frontend through `@angular/build:unit-test`; functions directly. Never Karma/Jasmine                                                                                                                                    |
| `typecheck:spec` per package      | `tsc -p tsconfig.spec.json --noEmit`                                                                                                                                                                                    |
| root `gate` script                | build + every test + every spec typecheck; also runs `functions/` unit tests                                                                                                                                            |
| Playwright journeys               | `workers: 1`, `fullyParallel: false`, **no `webServer`** — `scripts/e2e.sh` owns emulators, on its **own ports** (`firebase.e2e.json`) so dev and e2e coexist                                                           |
| Doc comments cite the plan        | `§6`-style references to this file                                                                                                                                                                                      |

Not borrowed: hubbub's Postgres `fakeClient` harness (we are on Firestore — the
emulator specs in `functions/` are the model) and its esbuild bundling (plain
`tsc` like `functions/`, unless a dependency forces bundling).

**Known traps, inherited:**

- The predeploy hook must invoke `tsc` via `$RESOURCE_DIR/node_modules/.bin/tsc`
  directly, never `npm run build` — `firebase deploy` runs scripts through dash
  and dies with `/bin/sh: 0: Illegal option --`. `firebase.json` already does
  this for `functions/`; the admin codebase entry must copy it.
- `functions/` emulator specs run with `--config ../firebase.json`; adding the
  admin codebase to that file means those specs will try to load both codebases.
  Verify `functions/` tests still pass in M2 (the admin source may need to exist
  and compile before any emulator run).
- **`@nightsky/schema` must not appear in admin-functions' package.json at all**
  — not even devDependencies. Cloud Build runs `npm install` (devDeps included)
  against the deployed package.json and 404s on anything registry-less
  (`'@nightsky/schema@*' is not in this registry`). The import still resolves
  locally through the workspace symlink in root node_modules, and esbuild
  bundles it into lib/index.js, so the cloud never needs it. This is hubbub's
  arrangement too (its backend never declares `@overstory/schema`); it bit at
  first deploy, 2026-08-18.

---

## 5. Layout

```
packages/
  schema/            @nightsky/schema — zod + shared types (+ generated catalog.json from M7)
  admin-functions/   @nightsky/admin-functions — Firebase codebase "admin"
  admin-frontend/    @nightsky/console — the Angular app
  e2e/               @nightsky/e2e — Playwright journeys
functions/           unchanged: the phone app's callables (touched only in M10 for metering)
scripts/             e2e.sh and friends (repo root; new)
tools/               bootstrap_admin.mjs, migrate_corpus.mjs, export_scripts.mjs (new, node);
                     seed_scripts.py demoted to import-only
```

`firebase.json` gains:

```jsonc
"functions": [
  { "source": "functions", "codebase": "default", ... },
  { "source": "packages/admin-functions", "codebase": "admin",
    "predeploy": ["\"$RESOURCE_DIR/node_modules/.bin/tsc\" -p \"$RESOURCE_DIR\""] }
],
"storage": { "rules": "storage.rules" },
"hosting": { "site": "narrated-night-sky-admin", "public": "packages/admin-frontend/dist/...", ... }
```

plus a `firebase.e2e.json` with shifted emulator ports for the journey suite.

---

## 6. The data model

### Scripts and versions

```
scripts/{scriptId}                  ← head doc; KEEPS today's app-facing fields
  // app-facing (what functions/ synthesize + listScripts read today — unchanged):
  text            ← copy of the PUBLISHED version's text
  objectId, mode, kind, variant, tags[], lang, enabled, revision (int)
  // console-facing (new):
  title, publishedVersionId, draftVersionId, latestVersion (int)
  createdAt/By, updatedAt/By

scripts/{scriptId}/versions/{versionId}
  text, version (int), prevVersionId, nextVersionId   ← forward pointer written once, by the
                                                        callable creating version N+1 (§3.2)
  authorKind: 'human' | 'agent', agentRunId?, model?, promptVersion?
  createdAt/By, notes
```

**Compatibility is the design**: the head doc keeps exactly the shape
`functions/` reads today (`text`, `revision`, `enabled`, `lang`, …), so the
phone path never changes. Publishing copies the version's text onto the head and
bumps `revision`. The subcollection is purely console-facing.

Versions are a subcollection (1 MiB doc ceiling; arrays silently stop scaling)
and immutable (rollback trivial, audit honest) except the once-written
`nextVersionId`.

### The revision trap — the most important paragraph here

The phone caches audio under `scriptId | revision | renderSignature`. Therefore
**`revision` means the words changed**, not the document changed. Publish →
bump; metadata edit (title, tags) → must NOT bump, or every device re-bills the
corpus for a typo fix. Only the publish/rollback callable writes `revision`.
Rollback is a publish (revision bumps again), not an undo.

### Draft, publish, rollback

`listScripts` only ever sees head-doc text = published text. Editing writes a
new version doc and moves `draftVersionId`; the app sees nothing. Publishing
moves `publishedVersionId`, copies text to head, bumps `revision`, writes audit.
Rollback points `publishedVersionId` at an older version and does the same.

### Voice clusters

```
voiceClusters/{clusterId}           // 'fieldnote' | 'deep-field' | 'far-country' | 'close'
  label, description, provider, voiceName, stylePresetId | promptText, speakingRate?, updatedAt/By
voiceClusters/{clusterId}/history/{entryId}    // prior values, who, when — "what did far-country
                                               // sound like last month" is a real question
```

Render signature is computed from **resolved** values, never the cluster name
(`PROGRESS.md` §2). The console shows a cache-orphan estimate before saving a
remap — a remap has a bill attached.

### Spend, audit

```
usage/{uid}/months/{YYYY-MM}        characters, requests, estimatedCostUsd, byProvider{}, updatedAt
adminUsage/{uid}/days/{YYYY-MM-DD}  auditionCharacters, requests   ← the daily audition cap reads this
auditLog/{entryId}                  actorUid, action, target, before?, after?, at
adminGrants/{uid}                   grantedBy, grantedAt, reason, revoked?
agentRuns/{runId}                   status, stages[], model, promptVersion, tokenSpend, outputs
```

`usage` is written transactionally inside `functions/` `synthesize` (M10 — does
not exist yet). `auditLog` is append-only, admin-read, written by every
publish/rollback/grant/remap/audition.

---

## 7. Authorization (M2 — build first)

- **Enforcement**: custom claim `admin: true`. **Record**: `adminGrants/{uid}`.
  One callable, `setAdminGrant`, writes both; nothing else ever sets the claim.
- **Bootstrap**: nobody can grant the first claim. `tools/bootstrap_admin.mjs`
  (Admin SDK, ADC), run once per environment, documented in §10. Works against
  the auth emulator too (e2e seed uses the same code path).
- **Revocation is not instant** (claims live in ID tokens up to an hour): revoke
  also calls `revokeRefreshTokens(uid)`, and **write-path callables re-read
  `adminGrants/{uid}`** rather than trusting the claim. Reads may trust the
  claim; writes verify.
- Three layers: Firestore rules (admin reads only, no client writes — security),
  callable guards (claim before payload — security), Angular route guard
  (manners). The tests say which is which.

`requireAdmin(request)` in admin-functions: unauthenticated → `unauthenticated`;
no claim → `permission-denied`; then zod-parse payload → `invalid-argument`. In
that order, always, so the boundary spec's three rows hold for every callable.

---

## 8. Features, by milestone

### M5–M6 — scripts

Callables: `createScript`, `saveDraft`, `publishScript`, `rollbackScript`,
`updateScriptMetadata` (no revision bump — enforced and tested),
`setScriptEnabled`, `setAdminGrant` (from M2). Console: list (filter by
mode/tag, sort, published-vs-draft state per row, client-side full-text search
over loaded text), editor (monospace body, front-matter as real form controls,
char count, estimated cost per voice), version history with diff between any two
versions (small in-repo LCS diff — no heavyweight dependency), publish/rollback
with confirmation. `language` treated as a real field throughout even while only
`en-US` exists.

Migration: `tools/migrate_corpus.mjs` — for each existing `scripts/{id}` head
doc, create `versions/1` from its current text, set pointers
(`publishedVersionId = draftVersionId = 1`, `latestVersion = 1`), leave
`text`/`revision` untouched. Idempotent. Run against emulator in tests and once
against prod at deploy time.

### M7 — corpus health + catalog + mirror

- `./gradlew :sky:exportCatalog` — JavaExec task (model: `previewNights`)
  printing/writing `SkyCatalog.ALL` as JSON to
  `packages/schema/src/catalog.json`, generated-but-committed with a header.
  `@nightsky/schema` exports it typed; console and admin-functions both import
  it (the fact-checker needs it too).
- Health panel: **orphaned scripts** (objectId not in catalog), **silent
  objects** (catalog object with no `sleep`-mode script — sleep is the default
  and `mode` is a hard filter, so these are never heard by anyone), unpublished
  drafts older than N days, coverage by mode/kind/tag.
- `tools/export_scripts.mjs`: published versions → `content/scripts/*.md` (front
  matter + body, same format), so git mirrors the corpus. Run manually or from
  CI; document in §10.
- Retire `render_tts.py --dry-run` as "the only check" (update
  `CLAUDE.md`/`PROGRESS.md` notes).

### M8–M9 — clusters and audition

- Seed the four clusters from today's `GEMINI_STYLES` + defaults; edit UI with
  history and cache-orphan estimate; inline preview via audition.
- `previewSynthesis({ scriptId? | rawText?, clusterId? | voiceParams, stylePromptOverride? })`
  → synthesises via the same Cloud TTS REST calls as
  `functions/src/providers.ts` (duplicated into admin-functions deliberately —
  separate codebase, separate identity), writes `previews/{uid}/{previewId}.mp3`
  to Storage, returns a signed URL + fully resolved parameters. Guards: admin
  claim + grant re-read; **per-admin daily character cap** vs `adminUsage`;
  audit entry with resolved params. `storage.rules`: `previews/{uid}/**`
  readable by that uid/admins, writable by nobody (Admin SDK only). 30-day
  lifecycle rule is a console-side human step (§10).
- Bulk audition: one script × every cluster, or one cluster × N scripts,
  rendered into a comparison page with players side by side.
- Fixture path: like `functions/`, `FUNCTIONS_EMULATOR` returns the canned MP3
  so emulator specs and journeys never reach Cloud TTS.

### M10 — metering, spend, warnings

- In `functions/` `synthesize`: transactional increment of
  `usage/{uid}/months/{YYYY-MM}` (characters, requests, estimatedCostUsd,
  byProvider). This is launch blocker 5 and lands in the default codebase.
- Console: per-user table (this month + last, sparkline), abuse signals
  (chars/day, requests/hour, distinct-scripts ÷ corpus-size, admin audition
  spend), warning thresholds. Thresholds live in `config/limits` (a Firestore
  doc, edited in the console) with sensible defaults; crossing one shows a
  banner. (Email/push alerts are out of scope for now — flagged in §11.)

### M11 — scriptwriting harness

- `startScriptRun` creates `agentRuns/{runId}` and returns; a Firestore
  `onDocumentCreated` trigger executes stages (researcher → writer →
  fact-checker → proofreader → tone-shifter ×2) and updates the doc; the console
  subscribes and shows live progress. Runs are jobs, not requests.
- Provider-agnostic interface (Claude / Gemini via REST, secrets
  `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`), model chosen per run in the UI.
- The **fact-checker is not the proofreader**: it gets the catalog row (M7) and
  must verify or flag every numeric claim.
- Output is **draft versions only** (`authorKind: 'agent'`, run id, model,
  promptVersion), review happens in the M6 diff UI, and a human presses publish.
- Stage prompts: versioned markdown in the repo under
  `packages/admin-frontend/public/prompts/`, pre-filled into an editable
  textarea per run (Eric's answer in §3.5). The run records the final prompt
  text actually used.

### M13 — Gemini via Vertex (decision 13)

- `llm.ts` `callGemini` → `POST
  https://us-central1-aiplatform.googleapis.com/v1/projects/{PROJECT}/locations/us-central1/publishers/google/models/{model}:generateContent`
  with a `GoogleAuth` cloud-platform token (dep already present). Same
  request/response body shape as the AI Studio endpoint — only host, path and
  auth change. Drop `GEMINI_API_KEY` everywhere.
- `setGlobalOptions({ serviceAccount: 'nightsky-admin@…' })` in the admin
  codebase only. **Deploy fails until the SA exists** — gcloud steps in
  `docs/gcp-gemini.md` §3 run first (needs-a-human list, §10).
- Emulator fixture path untouched; unit spec pins the URL/body/auth shape so
  the emulator's blindness to `callGemini` is covered.

### M14 — model enumeration (decision 14)

- `listLlmModels` admin callable: Anthropic `GET /v1/models` (key from the
  secret; absent key → that provider reports an `error` string, not a throw)
  + Vertex `GET /v1beta1/publishers/google/models`, filtered to text-capable
  `gemini-*` (no `-tts`/`-image`/embedding/computer-use), mapped to
  `{ provider, id, label }`. Emulator returns a deterministic fixture list.
- Writer UI: dropdown from the callable, custom escape hatch stays,
  `MODEL_CHOICES` deleted.

### M15 — script types as data (decision 15)

- Schema: `ScriptTag` → slug (`/^[a-z][a-z0-9-]{1,30}$/`), `ScriptTypeDoc`
  (label, description, promptAddendum, enabled, sortOrder, audit fields),
  `upsertScriptType` callable (audited, `upsertVoiceCluster` shape).
- `tools/seed_script_types.mjs` seeds dreamy / historical / scientific /
  informative / artistic. `preview` stays a special non-type.
- Console: Types panel (clusters-page shape); Writer's register dropdown goes
  live from `scriptTypes/`.

### M16 — pipeline as data (decision 15)

- `PipelineSpec = { overallPrompt, stages: [{ id, title, system, prompt,
  factCheck? }], modeShifts: { sleep, stargazing }, version }`, templates with
  `{{overallPrompt}} {{object}} {{catalogRow}} {{type}} {{typePrompt}}
  {{prev}} {{<stageId>}}`. In-repo default = today's `prompts.ts` wording,
  converted; `config/scriptPipeline` overrides it; a request-level spec
  overrides that (advanced UI). Run doc stores the resolved spec;
  `promptVersion` becomes `pipeline@v{N}` from the config doc.
- Worker runs the chain linearly; a `factCheck` stage gets `parseFactCheck`
  (flags onto the stage, corrected text flows on); the chain's final output
  feeds both mode shifts. `AgentStageName` relaxes to slug.
- Console: Pipeline panel — edit overall prompt, stage list (add / remove /
  reorder / edit), mode-shift prompts; save is an audited `updatePipeline`;
  reset-to-default button. The overall prompt moved here from
  `public/prompts/scriptwriter.md`; the md file is DELETED — its text now
  lives verbatim in `DEFAULT_PIPELINE.overallPrompt`, so there is one copy.
  The per-run spec override exists at the API level (`StartScriptRunRequest
  .pipeline`, emulator-tested); the Writer UI deliberately does not surface
  it — the Pipeline panel is the editor, the Writer's textarea covers the
  common one-run disagreement (the overall prompt).

### M17 — the "M4 go" flow

- `config/scriptgen` `{ provider, model, variant }` defaults + audited
  updater (edited from the Pipeline panel).
- `startScriptBatch({ objectId, types?, provider?, model?, variant? })`:
  validates the object, loads enabled types (or the subset), creates one
  `agentRuns` doc per type sharing a `batchId` — the existing worker and live
  UI do the rest. Defaults come from config; nothing needs typing but the
  object.
- Writer UI: quick card on top — object picker, "Generate all types", quiet
  line naming the defaults; runs list groups by batch. e2e journey: pick
  object, go, N fixture runs complete, drafts exist.

---

## 9. Testing

- **schema**: vitest — every schema accepts a known-good doc and rejects each
  malformation.
- **admin-functions**: vitest units + emulator specs (`emulators:exec`,
  `functions/` style), and **`boundary.spec.ts`** — table-driven over the whole
  surface, three rows per callable (anonymous → `unauthenticated`; signed-in
  non-admin → `permission-denied`; admin + garbage → `invalid-argument`), plus
  the hubbub export-set assertion: the table `.sort()`-equals
  `Object.keys(adminFunctions)` minus an explicit allowlist, so a new callable
  fails the suite until its boundary behaviour is written down. Use hubbub's
  `runCallable`/`expectHttpsError` helper shape.
- **rules**: `@firebase/rules-unit-testing` — non-admin read denied, admin read
  allowed, client write denied on every collection _including as admin_.
- **console**: vitest via `@angular/build:unit-test`; TestBed, stub services
  holding signals, `fixture.componentRef.setInput`, `whenStable()` +
  `detectChanges()`.
- **e2e**: Playwright, `workers: 1`, no `webServer`; `scripts/e2e.sh` owns
  emulators on e2e-only ports. Personas with fixed uids: `ADMIN`, and `INTRUDER`
  (signed in, no grant). The intruder journey is the one that matters: every
  admin route → locked screen; a callable invoked directly from the browser
  context returns `permission-denied`; a direct Firestore read is denied. Not
  just that the UI hides things — that there is nothing to reach.
- Root `gate` = build + all of the above except e2e + `functions/` unit tests.
  CI runs gate; e2e runs pre-push/CI (wire into `hooks/` once it exists and is
  stable).

---

## 10. Deployment and the needs-a-human list

Nothing below blocks local development (everything runs against emulators).
Eric's checklist for going live, in order:

**Pending deploys as of 2026-08-22 — none.**
`firebase deploy --only functions:admin` ran on 2026-08-22 (20 functions,
clean), carrying the researcher stage's précis instruction and the N16
`systemInstruction` fix. `getScriptText` turned out to be gone from prod
already, so nothing prompted for deletion. The default codebase has no
outstanding change and nothing hosting-side changed.

Checked after, because a redeploy is when the empty-IAM scar bites:
`previewsynthesis` still carries `allUsers → roles/run.invoker` and
`agentrunworker` still carries `nightsky-admin@` only. **The trap when
checking that:** `gcloud run services get-iam-policy previewSynthesis` — the
camelCase *function* name — returns `{"etag": "ACAB"}`, no bindings and no
error, which reads exactly like the scar. The Cloud Run service is lowercase
(`previewsynthesis`). Same family as the `${M}:` 404: a bad name cosplaying as
a missing thing.

*Migrated 2026-08-29: what is left of this list is [#30][30]. The rest is done, and kept as a
record.*

1. **Run the bootstrap grant** once:
   `node tools/bootstrap_admin.mjs <uid-or-email>` with ADC against prod. (Your
   Google account must already exist — sign-ups are disabled, accounts are
   pre-created.)
2. ~~**Enable Cloud Storage**~~ — done (Eric, 2026-08-17). ~~Still to do: the
   30-day lifecycle rule on `previews/`~~ — done (Eric, 2026-08-18; verified:
   `Delete` at age 30 on `matchesPrefix: previews/`).
3. ~~**Create a hosting site**~~ — decided: the project's **default site**
   (`narrated-night-sky.web.app`) hosts the console; no separate site, no
   `"site"` key in firebase.json. Web config comes from Hosting's reserved URL
   `/__/firebase/init.json`, fetched in `main.ts` before bootstrap — nothing to
   paste into the repo. **Verify at first deploy** that it serves real values;
   if it 404s, register a Web app in the Firebase console (Project settings →
   Your apps) and it will.
4. ~~**Set secrets**: `firebase functions:secrets:set ANTHROPIC_API_KEY`~~ —
   done 2026-08-18. (`GEMINI_API_KEY` is gone as of M13 — Gemini authenticates
   as the runtime service account. The old secret still exists in Secret
   Manager; deleting it is in §1 Next up cleanup.)
4b. **Create `nightsky-admin@` and grant it** — the gcloud block in
   `docs/gcp-gemini.md` §3 (SA, three project roles, two grants to you), then
   `python tools/check_gemini_credentials.py` to prove it. **Half done as of
   2026-08-18: the SA exists, the grants have NOT been run** (verified: zero
   bindings). Deploys currently succeed anyway only because of the
   `setGlobalOptions` bug in §1 Next up N1 — run the grants before or with
   that fix.
5. ~~**Deploy** (build the console first: `npm run build`):
   `firebase deploy --only functions:admin,firestore:rules,storage,hosting`~~ —
   done 2026-08-18 (both codebases, hosting, rules), after re-enabling
   `compute.googleapis.com` (see the 2026-08-18 session note). Caveat: the
   admin functions deployed under the wrong identity — N1.
6. ~~**Run the corpus migration** once: `node tools/migrate_corpus.mjs` (prod
   flag), then `node tools/seed_clusters.mjs`, then
   `node tools/seed_script_types.mjs`~~ — done 2026-08-18 (migration by Eric,
   verified against prod; clusters and script types were already seeded — 4
   and 5 docs respectively).
7. ~~Optionally: a dedicated service account for the admin codebase~~ — no
   longer optional and no longer a human step in code terms: M13 sets
   `serviceAccount` in the admin codebase. The human half is item 4b.

Hosting has no IP allowlist; the bundle is public and must be safe to index. The
lock is server-side only.

---

## 11. Open questions for Eric

**Migrated 2026-08-29:** open questions are now issues labelled `question` ([#31][31] is the one
that was live here). Answered ones still move to §3, because that is where the reasoning belongs.

Live list — answered items move to §3.

Nothing open right now — everything raised so far is answered and folded into
§3 (items 9-12 are the 2026-08-17 review batch).

<!-- Issue links. The tracker is the source of truth; see CLAUDE.md. -->
[6]: https://github.com/ericeslinger/strange-seas/issues/6
[7]: https://github.com/ericeslinger/strange-seas/issues/7
[13]: https://github.com/ericeslinger/strange-seas/issues/13
[14]: https://github.com/ericeslinger/strange-seas/issues/14
[15]: https://github.com/ericeslinger/strange-seas/issues/15
[16]: https://github.com/ericeslinger/strange-seas/issues/16
[17]: https://github.com/ericeslinger/strange-seas/issues/17
[18]: https://github.com/ericeslinger/strange-seas/issues/18
[30]: https://github.com/ericeslinger/strange-seas/issues/30
[31]: https://github.com/ericeslinger/strange-seas/issues/31
[32]: https://github.com/ericeslinger/strange-seas/issues/32
[33]: https://github.com/ericeslinger/strange-seas/issues/33
