---
name: strange-seas-tts-cache
description: Inspect durable Cloud Storage TTS audio cache coverage and queue asynchronous batch pre-render jobs in Firestore using tools/corpus-renders.mjs. Use ONLY when the user explicitly asks to check TTS cache status or pre-render/cache audio — never invoke automatically during scriptwriting.
---

# Strange Seas TTS Audio Cache (Direct Firestore)

Use `tools/corpus-renders.mjs` to inspect what is cached in Cloud Storage (`ttsRenders/`) and to queue `renderJobs/{jobId}` documents that automatically trigger the live `renderJobWorker` Cloud Function in Firebase.

> **Cost & Safety Guardrails**
> - **Always run `--dry-run` first** before queuing a batch job, and report the script count, voice cluster count, uncached pair count, and estimated characters to synthesize.
> - **Never render unpublished drafts** unless the user explicitly asks to audition-cache a specific draft (which requires `--allow-unpublished`).

## 1. Preflight

```bash
test -f packages/schema/dist/index.js || npm run build:schema
```

## 2. Inspect Cache Coverage

Corpus-wide cache summary across all enabled published scripts and live voice clusters:

```bash
node tools/corpus-renders.mjs summary --lang en-US
```

Single-script cache status:

```bash
node tools/corpus-renders.mjs status <scriptId> --lang en-US
```

## 3. Preview and Queue a Batch Pre-Render Job

Preview what would be synthesized (writes nothing to Firestore):

```bash
# Specific published scripts:
node tools/corpus-renders.mjs queue --scripts albireo__sleep__any__01,vega__sleep__any__01 --dry-run

# Or all enabled published scripts missing any live voice cluster (up to --limit):
node tools/corpus-renders.mjs queue --missing --limit 50 --dry-run
```

Optional filters:
- `--clusters fieldnote,deep-field` — restrict to specific voice clusters.
- `--force` — re-synthesize and overwrite existing cached audio.
- `--allow-unpublished` — only when the user explicitly requests caching an unpublished draft.

Once the dry-run numbers look right, drop `--dry-run` to write the `queued` job doc to `renderJobs/` (this triggers `renderJobWorker` in Firebase automatically):

```bash
node tools/corpus-renders.mjs queue --scripts <id1,id2>
```

## 4. Check Job Progress

```bash
node tools/corpus-renders.mjs job <jobId>
```

Report `status` (`queued` / `running` / `done` / `failed`), `completed`/`total`, `cached`, `skipped`, `failed`, and any `failedItems`.
