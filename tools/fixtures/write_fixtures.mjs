#!/usr/bin/env node
/**
 * Writes the stock-narration corpus (`docs/tour-grammar.md` §2) — the openings, the 49
 * directional cues, the settle, the transition and the release.
 *
 *   node tools/fixtures/write_fixtures.mjs --start fx-open --count 15
 *   node tools/fixtures/write_fixtures.mjs --collect <runId>            # read and lint
 *   node tools/fixtures/write_fixtures.mjs --collect <runId> --write    # …and create them
 *
 * A whole family at once — 49 runs for the directions, one per slot:
 *
 *   node tools/fixtures/write_fixtures.mjs --start direction --count 4
 *   node tools/fixtures/write_fixtures.mjs --collect direction --write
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
  FIXTURES,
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

async function start(fixtureId, count, { quiet = false } = {}) {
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
  if (quiet) {
    console.log(`  ${fixture.id} → ${ref.id}`);
    return;
  }
  console.log(`✓ started ${fixture.id} ×${count} on ${PROVIDER}/${MODEL}`);
  console.log(`  run ${ref.id}`);
  console.log(`  node tools/fixtures/write_fixtures.mjs --collect ${ref.id}`);
}

async function collect(runId, write) {
  const snapshot = await db.collection('agentRuns').doc(runId).get();
  if (!snapshot.exists) throw new Error(`no run ${runId}`);
  const run = snapshot.data();
  if (run.fixturesCollectedAt && write) {
    console.log(`run ${runId} was already written at ${run.fixturesCollectedAt} — skipping`);
    return;
  }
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
  // Stamped so a family collect can be re-run as the slower runs finish without writing
  // the same phrasings twice. --write appends variants by design, so nothing else would
  // stop a second pass over the same run from doubling the corpus.
  await db.collection('agentRuns').doc(runId).update({ fixturesCollectedAt: now });
  console.log(`✓ ${created} scripts created, disabled and unpublished — publish from the console`);
}

const FAMILIES = ['opening', 'direction', 'settle', 'transition', 'release'];

/**
 * Every slot in a family, one run each.
 *
 * One run per slot rather than one for the lot: a direction cue's whole job is to be about
 * its own patch of sky, and a single call asked for all forty-nine would have to hold
 * forty-nine different constraints at once. The variants *within* a slot still come from
 * one call, which is where seeing the others actually helps.
 */
async function startFamily(family, count) {
  const slots = FIXTURES.filter((f) => f.family === family);
  console.log(`${slots.length} slots in ${family}, ${count} phrasings each\n`);
  for (const fixture of slots) await start(fixture.id, count, { quiet: true });
  console.log(`\n✓ ${slots.length} runs queued`);
  console.log(`  node tools/fixtures/write_fixtures.mjs --collect ${family}` + (has('--write') ? ' --write' : ''));
}

/** Every finished, uncollected run in a family. */
async function collectFamily(family, write) {
  const snapshot = await db
    .collection('agentRuns')
    .where('batchId', '==', `fixtures-${family}`)
    .get();
  const runs = snapshot.docs.filter((doc) => doc.data().status === 'done');
  const pending = snapshot.docs.length - runs.length;
  const fresh = runs.filter((doc) => !doc.data().fixturesCollectedAt);

  console.log(`${snapshot.docs.length} runs in fixtures-${family}: ${runs.length} done, ${pending} not yet, ${fresh.length} uncollected\n`);
  for (const doc of fresh) await collect(doc.id, write);
  if (pending) console.log(`\n${pending} still running — re-run this to pick them up.`);
}

const startArg = value('--start');
const collectArg = value('--collect');
if (startArg && FAMILIES.includes(startArg)) {
  await startFamily(startArg, Number(value('--count', '4')));
} else if (startArg) {
  await start(startArg, Number(value('--count', '12')));
} else if (collectArg && FAMILIES.includes(collectArg)) {
  await collectFamily(collectArg, has('--write'));
} else if (collectArg) {
  await collect(collectArg, has('--write'));
} else {
  console.error(
    'usage: --start <fixtureId|family> [--count N] | --collect <runId|family> [--write]\n' +
      `       families: ${FAMILIES.join(', ')}`,
  );
  process.exitCode = 1;
}
