#!/usr/bin/env node
/**
 * Writes the stock-narration corpus (`docs/tour-grammar.md` §2) — the openings, the 49
 * directional cues, the settle, the transition and the release.
 *
 *   node tools/fixtures/write_fixtures.mjs --start fx-open --count 15
 *   node tools/fixtures/write_fixtures.mjs --collect <runId>            # read and lint
 *   node tools/fixtures/write_fixtures.mjs --collect <runId> --write    # …and create them
 *
 * This laptop has no ADC of its own, so every invocation wants:
 *   GOOGLE_APPLICATION_CREDENTIALS=~/.config/gcloud/legacy_credentials/<you>/adc.json
 *
 * ## Why this is a tool and not a console button
 *
 * The scriptwriting pipeline produces one script per (object, type), because the type *is*
 * the variant — see StartScriptRunRequest. A fixture wants the opposite shape: one slot,
 * many phrasings, chosen between at random on different nights. So the phrasings ride the
 * `variant` field, which nothing else populates, and one model call produces all of them
 * at once — which is also better writing, because a model asked for fifteen openings can
 * see the fourteen it has already written and make the fifteenth different.
 *
 * ## How it runs the model
 *
 * By creating an `agentRuns` document, which is what starting a run *is* — `startScriptRun`
 * does nothing else, and the deployed `agentRunWorker` trigger does the work. So this needs
 * no API key, no Vertex client and no local model plumbing, and the run doc records the
 * resolved pipeline and the model exactly as any other run does. `experiment: true` keeps
 * the worker from drafting anything: the text stays on the run until it has been read.
 *
 * ## What it will and will not do to the corpus
 *
 * Scripts are created **disabled, unpublished, at version 1**, exactly as `createScript`
 * leaves them. `listScripts` filters on `enabled`, so nothing this writes can reach a
 * sleeper until somebody publishes it from the console. That is deliberate: this text is
 * the only narration every single night plays, and no model output should become audible
 * without a person having read it.
 */
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import {
  FIXTURES_BY_ID,
  FIXTURE_SYSTEM,
  fixturePrompt,
  lintFixture,
  repeatedOpeners,
  splitFixtureDraft,
} from '@nightsky/schema';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT = 'narrated-night-sky';
const OUT_DIR = join(HERE, 'drafts');

const argv = process.argv.slice(2);
const has = (flag) => argv.includes(flag);
const value = (flag, fallback = null) => {
  const index = argv.indexOf(flag);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};

const PROVIDER = value('--provider', 'gemini');
const MODEL = value('--model', 'gemini-3.7-flash');

initializeApp({ projectId: PROJECT });
const db = getFirestore();

function pipelineFor(fixture, count) {
  // A single stage. No research — there are no sources for a sentence about nothing in
  // particular — and no fact-check, because lintFixture is stricter than a model and free.
  return {
    overallPrompt: FIXTURE_SYSTEM,
    stages: [
      {
        id: 'write',
        title: `Write ${count} × ${fixture.id}`,
        system: FIXTURE_SYSTEM,
        prompt: fixturePrompt(fixture, count),
        provider: PROVIDER,
        model: MODEL,
      },
    ],
    version: 0,
  };
}

async function start(fixtureId, count) {
  const fixture = FIXTURES_BY_ID.get(fixtureId);
  if (!fixture) throw new Error(`no fixture called ${fixtureId}`);

  const now = new Date().toISOString();
  const pipeline = pipelineFor(fixture, count);
  const run = {
    objectId: fixture.id,
    tag: 'stock',
    provider: PROVIDER,
    model: MODEL,
    prompt: FIXTURE_SYSTEM,
    promptVersion: 'fixtures@1',
    pipeline,
    typePrompt: '',
    batchId: `fixtures-${fixture.family}`,
    // No draft: the phrasings are one reply that still has to be split, and half of a
    // fifteen-way answer landing on a script would be worse than nothing.
    experiment: true,
    status: 'queued',
    // One entry per pipeline stage, pending. The worker looks each stage up by name and
    // mutates it in place, so an empty array here is not "no progress yet" — it is a run
    // that dies with "Cannot set properties of undefined". The schema cannot catch it: an
    // empty stages array is perfectly valid, it just does not match the pipeline.
    stages: pipeline.stages.map((stage) => ({ name: stage.id, status: 'pending' })),
    resultScriptIds: [],
    totalInputTokens: 0,
    totalOutputTokens: 0,
    createdAt: now,
    createdBy: 'tool:write-fixtures',
  };

  const ref = await db.collection('agentRuns').add(run);
  console.log(`✓ started ${fixture.id} ×${count} on ${PROVIDER}/${MODEL}`);
  console.log(`  run ${ref.id}`);
  console.log(`  node tools/fixtures/write_fixtures.mjs --collect ${ref.id}`);
}

async function collect(runId, write) {
  const snapshot = await db.collection('agentRuns').doc(runId).get();
  if (!snapshot.exists) throw new Error(`no run ${runId}`);
  const run = snapshot.data();
  if (run.status !== 'done') {
    console.log(`run ${runId} is ${run.status}${run.error ? `: ${run.error}` : ''}`);
    return;
  }

  const fixture = FIXTURES_BY_ID.get(run.objectId);
  if (!fixture) throw new Error(`run ${runId} is not a fixture run (${run.objectId})`);

  const pieces = splitFixtureDraft(run.finalText ?? '');
  console.log(`${fixture.id} — ${pieces.length} phrasings from ${run.model}\n`);

  const accepted = [];
  for (const [index, text] of pieces.entries()) {
    const findings = lintFixture(fixture.id, text);
    const label = String(index + 1).padStart(2, '0');
    console.log(`${findings.length ? '✗' : '✓'} ${label}  ${text}`);
    for (const finding of findings) console.log(`      ${finding.rule}: ${finding.detail}`);
    if (!findings.length) accepted.push(text);
  }

  const repeated = repeatedOpeners(pieces);
  if (repeated.length) {
    // Not a lint failure: sameness is taste, and it is a property of the batch rather than
    // of any one clip. But it is the exact thing that went wrong the first time, so it is
    // worth saying out loud rather than leaving to be noticed at three in the morning.
    console.log('\n  same opening words:');
    for (const [opener, count] of repeated) console.log(`    ${count}× "${opener}…"`);
  }

  await mkdir(OUT_DIR, { recursive: true });
  const file = join(OUT_DIR, `${fixture.id}.json`);
  await writeFile(file, `${JSON.stringify({ runId, fixture: fixture.id, model: run.model, pieces }, null, 2)}\n`);
  console.log(`\n${accepted.length}/${pieces.length} clean → ${file}`);

  if (!write) {
    console.log('  (--write creates them as disabled, unpublished scripts)');
    return;
  }
  if (!accepted.length) throw new Error('nothing passed the lint — refusing to write');

  // Variants continue from whatever is already there, so a second run of the same slot
  // adds phrasings instead of colliding with the first run's and being skipped. Re-running
  // a prompt to see whether it writes better is the normal thing to do here; losing the
  // output because variant 01 was taken is not a useful way to find that out.
  const existing = await db.collection('scripts').where('objectId', '==', fixture.id).get();
  const highest = existing.docs.reduce(
    (max, doc) => Math.max(max, Number(doc.data().variant) || 0),
    0,
  );
  if (highest) console.log(`  ${highest} already written; this batch starts at ${highest + 1}`);

  const now = new Date().toISOString();
  let created = 0;
  for (const [index, text] of accepted.entries()) {
    const variant = String(highest + index + 1).padStart(2, '0');
    const id = `${fixture.id}__sleep__any__${variant}`;
    const head = db.collection('scripts').doc(id);
    if ((await head.get()).exists) {
      console.log(`  · ${id} exists, left alone`);
      continue;
    }
    // The same two writes createScript makes, and the same starting state: disabled, no
    // published version. Nothing here can be heard until a person publishes it.
    await db.runTransaction(async (tx) => {
      tx.set(head, {
        id,
        objectId: fixture.id,
        mode: 'sleep',
        kind: 'any',
        variant,
        tags: ['stock'],
        lang: 'en-US',
        title: `${fixture.displayName} — ${variant}`,
        enabled: false,
        revision: 1,
        text,
        publishedVersionId: null,
        draftVersionId: 'v1',
        latestVersion: 1,
        createdAt: now,
        createdBy: 'tool:write-fixtures',
        updatedAt: now,
        updatedBy: 'tool:write-fixtures',
      });
      tx.set(head.collection('versions').doc('v1'), {
        text,
        version: 1,
        prevVersionId: null,
        nextVersionId: null,
        authorKind: 'agent',
        agentRunId: runId,
        model: run.model,
        promptVersion: run.promptVersion,
        createdAt: now,
        createdBy: 'tool:write-fixtures',
      });
    });
    created += 1;
  }
  console.log(`✓ ${created} scripts created, disabled and unpublished — publish from the console`);
}

const startId = value('--start');
const runId = value('--collect');
if (startId) {
  await start(startId, Number(value('--count', '12')));
} else if (runId) {
  await collect(runId, has('--write'));
} else {
  console.error('usage: --start <fixtureId> [--count N] | --collect <runId> [--write]');
  process.exitCode = 1;
}
