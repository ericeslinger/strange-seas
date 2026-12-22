---
name: strange-seas-scriptwriter
description: Write, revise, and compare unpublished Strange Seas sleep narration scripts directly in Firestore using tools/corpus-scripts.mjs. Use when asked to draft sky object narrations, run Gemini vs. Claude scriptwriting comparisons, or launch parallel writer subagents. Never publishes or triggers TTS audio prerendering.
---

# Strange Seas Scriptwriter (Direct Firestore)

Use `tools/corpus-scripts.mjs` to inspect the Strange Seas catalog, read fetched research sources and constellation neighbours, write **unpublished** sleep-narration drafts directly into Firestore, and compare takes across models (e.g., Gemini vs. Claude).

> **Strict Separation of Concerns**
> - **Never publish** scripts (`publish --confirm`) unless the user explicitly approves publishing after reading them. Every new script stays `enabled: false` and `publishedVersionId: null`.
> - **Never trigger TTS prerendering** from this workflow. Audio caching is deliberately separate (see the `strange-seas-tts-cache` skill) so scriptwriting and model bake-offs incur zero TTS spend.

## 1. Preflight (Once per Cloud Session)

If `@nightsky/schema` has not been built yet in this VM, build it first, then verify Firestore connectivity:

```bash
test -f packages/schema/dist/index.js || npm run build:schema
node tools/corpus-scripts.mjs check-auth
```

If `check-auth` fails with a credential error, tell the user to add a Firestore-only service account (`roles/datastore.user`) as `FIREBASE_SERVICE_ACCOUNT_JSON` in **Project Settings → Environment → Environment variables** (raw JSON or base64-encoded JSON) and start a new session. Never print or inspect secret env vars.

## 2. Pull Live House Style and Target Context

Before writing a single word, pull the live house style and register definitions from Firestore:

```bash
node tools/corpus-scripts.mjs list-types
```

Find candidate objects (for example, Tier 1/2 objects or a specific constellation):

```bash
node tools/corpus-scripts.mjs list-objects --tier 1 --limit 30
node tools/corpus-scripts.mjs list-objects --constellation Orion
```

For each target object, fetch the authoritative catalog row, fetched encyclopedia sources, existing scripts, and published constellation neighbours:

```bash
node tools/corpus-scripts.mjs get-object <objectId> --with-research --with-neighbours
```

## 3. Writing Craft & Verification Rules

Follow the live `overallPrompt` and register `promptAddendum` returned by `list-types`:

- **Audience & posture:** Lying in bed with eyes closed, listening over quiet music. Never tell the listener to look up, step outside, or do anything effortful.
- **Voice:** Second person, present tense, unhurried. Sentences ease downward. The sky is indifferent and restful, never bleak.
- **Length & format:** 150–200 words. Flowing paragraphs separated by blank lines (each blank line is a breath). No headings, no bullet lists, no markdown, no stage directions, no mention of the app or narrator.
- **Spoken numbers:** Write numbers as a narrator speaks them ("four hundred and thirty light years", not "430 ly").
- **Factual accuracy (non-negotiable):** Ground every distance, date, magnitude, and discovery claim in the `catalogObjects` row and `researchSources` from `get-object --with-research`. Do a dedicated self-fact-check pass before saving — correct anything false without sterilizing gentle approximations (`"about three thousand light years"` for 3,200 is true and should stay).
- **Constellation differentiation:** Read `constellationNeighbours` from `get-object --with-neighbours`. Do not reuse their openings, central metaphors, or rhetorical cadence — a tour plays three to five objects in the same constellation back-to-back.
- **Ending:** End on something quiet that can be let go of.

## 4. Naming Variants for Side-by-Side Comparison (Gemini vs. Claude)

Do **not** overwrite an existing Claude-authored script unless the user explicitly asks to revise it.

To create a side-by-side comparison take for the same object and register:
- Keep `--tags <register>` set to the canonical register slug (e.g., `dreamy`, `historical`, `scientific`, `informative`, `artistic`).
- Choose a distinct `--variant` slug (max 32 chars), such as `<register>-gemini` (e.g., `--variant dreamy-gemini`) or `gemini-01`. This creates script ID `<objectId>__sleep__any__<variant>` cleanly alongside the existing script.
- Always record `--model` (e.g., `--model gemini-4-hydrogen` or whatever model wrote it) and brief `--notes` explaining the take or fact-check summary.

Save a new unpublished script:

```bash
node tools/corpus-scripts.mjs create-draft \
  --object albireo \
  --variant dreamy-gemini \
  --title "Albireo — two colours in the dark" \
  --tags dreamy \
  --model gemini-4-hydrogen \
  --notes "Gemini comparison take against existing sleep script; fact-checked against catalog + research." \
  --stdin <<'EOF'
<150-200 word narration paragraphs here>
EOF
```

Revise an existing draft without touching live published text or bumping `revision`:

```bash
node tools/corpus-scripts.mjs save-draft <scriptId> \
  --model gemini-4-hydrogen \
  --notes "Tightened opening and verified distance." \
  --stdin <<'EOF'
<revised narration text>
EOF
```

## 5. Comparing Takes Side-by-Side

To show all scripts and latest drafts for an object (word counts, models, variants, and full text):

```bash
node tools/corpus-scripts.mjs compare <objectId>
```

## 6. Running Parallel Writer Subagents

When writing scripts for multiple objects in parallel:
1. Run `list-types` and `list-objects` once in the parent session so every subagent gets the exact `objectId`, register (`--tags`), and non-colliding `--variant` slug.
2. Assign each subagent a disjoint set of `(objectId, variant)` pairs so two subagents never collide on the same `scriptId`.
3. Remind each subagent to run `get-object <id> --with-research --with-neighbours`, self-fact-check, save via `create-draft`, and **never** call `publish` or `corpus-renders.mjs`.
4. After subagents finish, run `compare <objectId>` (or summarize word counts, titles, and excerpts) so the user can evaluate the drafts side-by-side in chat or in the Strange Seas admin console.
