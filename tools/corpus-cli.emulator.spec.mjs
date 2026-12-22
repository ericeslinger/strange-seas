#!/usr/bin/env node
/**
 * Integration verification for `tools/corpus-scripts.mjs` and
 * `tools/corpus-renders.mjs` against the local Firestore emulator.
 *
 * Run via:
 *   npx firebase-tools emulators:exec --only firestore --project narrated-night-sky \
 *     "node tools/corpus-cli.emulator.spec.mjs"
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import {
  AuditEntry,
  RenderJobDoc,
  SCRIPT_TYPE_SEED,
  ScriptHead,
  ScriptVersion,
  VoiceCluster,
} from '@nightsky/schema';

import {
  renderCacheCoordinates as cliCoords,
  resolveClusterVoice as cliResolveVoice,
} from './lib/firestore-cli.mjs';

const TEST_CLUSTERS = [
  {
    id: 'fieldnote',
    label: 'Fieldnote',
    description: 'Default warm planetarium narrator',
    provider: 'gemini',
    voiceName: 'Charon',
    promptText: 'Read warmly and calmly.',
  },
  {
    id: 'close',
    label: 'Close',
    description: 'Chirp fallback fixture',
    provider: 'chirp',
    voiceName: 'en-US-Chirp3-HD-Aoede',
    speakingRate: 0.9,
  },
];

const ROOT = resolve(import.meta.dirname, '..');
const SCRIPTS_CLI = resolve(ROOT, 'tools/corpus-scripts.mjs');
const RENDERS_CLI = resolve(ROOT, 'tools/corpus-renders.mjs');

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('FIRESTORE_EMULATOR_HOST must be set (run under firebase emulators:exec).');
  process.exit(1);
}

initializeApp({ projectId: 'narrated-night-sky' });
const db = getFirestore();

function runCli(script, args, { input, expectFail = false } = {}) {
  try {
    const stdout = execFileSync(process.execPath, [script, ...args, '--emulator'], {
      cwd: ROOT,
      env: { ...process.env, CORPUS_ACTOR: 'test-runner' },
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (expectFail) {
      throw new Error(`Expected failure for ${args.join(' ')} but succeeded with: ${stdout}`);
    }
    return JSON.parse(stdout);
  } catch (err) {
    if (expectFail && err.status !== 0) {
      return { stderr: String(err.stderr ?? err.message) };
    }
    throw new Error(
      `CLI failed (${script} ${args.join(' ')}): ${err.stderr || err.message}`,
    );
  }
}

async function seed() {
  const now = new Date().toISOString();
  await db.collection('catalogObjects').doc('albireo').set({
    id: 'albireo',
    displayName: 'Albireo',
    kind: 'STAR',
    raHours: 19.512,
    decDegrees: 27.96,
    magnitude: 3.05,
    constellation: 'Cygnus',
    objectType: 'double star',
    washesOutUnderMoon: false,
    appeal: 0.9,
    priority: 0.95,
    tier: 1,
    aliases: ['Beta Cygni'],
    catalog: { hd: '183912' },
    source: 'test',
  });
  await db.collection('catalogObjects').doc('deneb').set({
    id: 'deneb',
    displayName: 'Deneb',
    kind: 'STAR',
    raHours: 20.69,
    decDegrees: 45.28,
    magnitude: 1.25,
    constellation: 'Cygnus',
    objectType: 'supergiant',
    washesOutUnderMoon: false,
    appeal: 0.9,
    priority: 0.9,
    tier: 1,
    aliases: ['Alpha Cygni'],
    catalog: {},
    source: 'test',
  });
  await db.collection('catalogObjects').doc('fx-open').set({
    id: 'fx-open',
    displayName: 'Session opening',
    kind: 'FIXTURE',
    objectType: 'opening',
    washesOutUnderMoon: false,
    priority: 1,
    tier: 1,
    aliases: [],
    catalog: {},
    source: 'test',
  });

  await db
    .collection('research')
    .doc('albireo')
    .collection('sources')
    .doc('wikipedia')
    .set({
      objectId: 'albireo',
      sourceId: 'wikipedia',
      url: 'https://en.wikipedia.org/wiki/Albireo',
      title: 'Albireo',
      text: 'Albireo (Beta Cygni) is a prominent double star about 430 light-years away.',
      contentHash: '0123456789abcdef',
      textCharacters: 75,
      fetchedAt: now,
    });

  // Existing published neighbours in Cygnus: one enabled `sleep`, one enabled `any`,
  // and one disabled `sleep` (must be excluded from --with-neighbours).
  await db.collection('scripts').doc('deneb__sleep__any__dreamy').set({
    id: 'deneb__sleep__any__dreamy',
    objectId: 'deneb',
    mode: 'sleep',
    kind: 'any',
    variant: 'dreamy',
    tags: ['dreamy'],
    lang: 'en-US',
    title: 'Deneb — the far tail of the swan',
    enabled: true,
    revision: 1,
    text: 'Far out in Cygnus, Deneb burns quiet and distant.',
    publishedVersionId: 'v1',
    draftVersionId: 'v1',
    latestVersion: 1,
    createdAt: now,
    createdBy: 'claude-pipeline',
    updatedAt: now,
    updatedBy: 'claude-pipeline',
  });
  await db.collection('scripts').doc('deneb__any__any__historical').set({
    id: 'deneb__any__any__historical',
    objectId: 'deneb',
    mode: 'any',
    kind: 'any',
    variant: 'historical',
    tags: ['historical'],
    lang: 'en-US',
    title: 'Deneb — any-mode historical',
    enabled: true,
    revision: 1,
    text: 'Deneb marks the bright tail of the northern cross.',
    publishedVersionId: 'v1',
    draftVersionId: 'v1',
    latestVersion: 1,
    createdAt: now,
    createdBy: 'claude-pipeline',
    updatedAt: now,
    updatedBy: 'claude-pipeline',
  });
  await db.collection('scripts').doc('deneb__sleep__any__disabled').set({
    id: 'deneb__sleep__any__disabled',
    objectId: 'deneb',
    mode: 'sleep',
    kind: 'any',
    variant: 'disabled',
    tags: ['dreamy'],
    lang: 'en-US',
    title: 'Deneb — disabled published script',
    enabled: false,
    revision: 1,
    text: 'Should not appear in audible constellation neighbours.',
    publishedVersionId: 'v1',
    draftVersionId: 'v1',
    latestVersion: 1,
    createdAt: now,
    createdBy: 'claude-pipeline',
    updatedAt: now,
    updatedBy: 'claude-pipeline',
  });

  await db.collection('scripts').doc('albireo__sleep__any__dreamy').set({
    id: 'albireo__sleep__any__dreamy',
    objectId: 'albireo',
    mode: 'sleep',
    kind: 'any',
    variant: 'dreamy',
    tags: ['dreamy'],
    lang: 'en-US',
    title: 'Albireo — Claude baseline',
    enabled: true,
    revision: 1,
    text: 'Gold and blue sit together at the beak of the swan.',
    publishedVersionId: 'v1',
    draftVersionId: 'v1',
    latestVersion: 1,
    createdAt: now,
    createdBy: 'claude-pipeline',
    updatedAt: now,
    updatedBy: 'claude-pipeline',
  });
  await db
    .collection('scripts')
    .doc('albireo__sleep__any__dreamy')
    .collection('versions')
    .doc('v1')
    .set({
      text: 'Gold and blue sit together at the beak of the swan.',
      version: 1,
      prevVersionId: null,
      nextVersionId: null,
      authorKind: 'agent',
      model: 'claude-sonnet',
      createdAt: now,
      createdBy: 'claude-pipeline',
    });

  for (const type of SCRIPT_TYPE_SEED) {
    await db.collection('scriptTypes').doc(type.id).set({
      ...type,
      updatedAt: now,
      updatedBy: 'seed',
    });
  }
  for (const cluster of TEST_CLUSTERS) {
    await db.collection('voiceClusters').doc(cluster.id).set(
      VoiceCluster.parse({
        ...cluster,
        updatedAt: now,
        updatedBy: 'seed',
      }),
    );
  }
}

await seed();

// 1. Check auth & types
const authRes = runCli(SCRIPTS_CLI, ['check-auth']);
assert.equal(authRes.ok, true);
assert.equal(authRes.authMode, 'emulator');

const typesRes = runCli(SCRIPTS_CLI, ['list-types']);
assert.ok(typesRes.overallPrompt.includes('Strange Seas'));
assert.equal(typesRes.scriptTypes.length, SCRIPT_TYPE_SEED.length);

// 2. List objects excludes fixtures by default and includes mode:'any' scripts
const objList = runCli(SCRIPTS_CLI, ['list-objects', '--constellation', 'Cygnus']);
assert.deepEqual(
  objList.objects.map((o) => o.id),
  ['albireo', 'deneb'],
);
assert.ok(
  objList.objects
    .find((o) => o.id === 'deneb')
    .sleepScripts.some((s) => s.id === 'deneb__any__any__historical'),
);

// 3. Get object with research & constellation neighbours (includes enabled sleep/any, excludes disabled)
const albireo = runCli(SCRIPTS_CLI, [
  'get-object',
  'albireo',
  '--with-research',
  '--with-neighbours',
]);
assert.equal(albireo.researchSources.length, 1);
assert.equal(albireo.researchSources[0].sourceId, 'wikipedia');
assert.deepEqual(
  albireo.constellationNeighbours.map((n) => n.scriptId),
  ['deneb__any__any__historical', 'deneb__sleep__any__dreamy'],
);

// 4. Create a side-by-side Gemini draft (unpublished, disabled)
const created = runCli(
  SCRIPTS_CLI,
  [
    'create-draft',
    '--object',
    'albireo',
    '--variant',
    'dreamy-gemini',
    '--title',
    'Albireo — Gemini take',
    '--tags',
    'dreamy',
    '--model',
    'gemini-4-hydrogen',
    '--notes',
    'Initial Gemini comparison draft',
    '--stdin',
  ],
  { input: 'Four hundred and thirty light years out, two quiet lanterns share one address.\n' },
);
assert.equal(created.id, 'albireo__sleep__any__dreamy-gemini');
assert.equal(created.published, false);
assert.equal(created.enabled, false);

// Reject duplicate script id and unknown catalog object
const dupFail = runCli(
  SCRIPTS_CLI,
  [
    'create-draft',
    '--object',
    'albireo',
    '--variant',
    'dreamy-gemini',
    '--title',
    'Duplicate',
    '--tags',
    'dreamy',
    '--text',
    'Should fail.',
  ],
  { expectFail: true },
);
assert.match(dupFail.stderr, /already exists/);

const unknownObjFail = runCli(
  SCRIPTS_CLI,
  [
    'create-draft',
    '--object',
    'no-such-star',
    '--variant',
    'dreamy-gemini',
    '--title',
    'Unknown',
    '--tags',
    'dreamy',
    '--text',
    'Should fail.',
  ],
  { expectFail: true },
);
assert.match(unknownObjFail.stderr, /does not exist/);

// Validate stored Firestore docs against @nightsky/schema
const headSnap = await db.collection('scripts').doc(created.id).get();
const parsedHead = ScriptHead.parse(headSnap.data());
assert.equal(parsedHead.enabled, false);
assert.equal(parsedHead.publishedVersionId, null);
assert.equal(parsedHead.draftVersionId, 'v1');
assert.equal(parsedHead.revision, 1);

const v1Snap = await headSnap.ref.collection('versions').doc('v1').get();
const parsedV1 = ScriptVersion.parse(v1Snap.data());
assert.equal(parsedV1.authorKind, 'agent');
assert.equal(parsedV1.model, 'gemini-4-hydrogen');

// 5. Save a second draft version — must link v1 -> v2 without touching revision/published
const saved = runCli(SCRIPTS_CLI, [
  'save-draft',
  created.id,
  '--model',
  'gemini-4-hydrogen',
  '--notes',
  'Softer closing sentence',
  '--text',
  'Four hundred and thirty light years out, amber and pale blue rest side by side in the dark.',
]);
assert.equal(saved.versionId, 'v2');

const afterSaveHead = ScriptHead.parse((await headSnap.ref.get()).data());
assert.equal(afterSaveHead.draftVersionId, 'v2');
assert.equal(afterSaveHead.latestVersion, 2);
assert.equal(afterSaveHead.publishedVersionId, null);
assert.equal(afterSaveHead.revision, 1);
assert.equal(
  (await headSnap.ref.collection('versions').doc('v1').get()).data().nextVersionId,
  'v2',
);
assert.equal(
  (await headSnap.ref.collection('versions').doc('v2').get()).data().prevVersionId,
  'v1',
);

// 6. Compare returns both Claude baseline and Gemini draft side-by-side
const compared = runCli(SCRIPTS_CLI, ['compare', 'albireo']);
assert.equal(compared.scriptCount, 2);
assert.deepEqual(
  compared.scripts.map((s) => s.variant),
  ['dreamy', 'dreamy-gemini'],
);
assert.equal(compared.scripts[0].latestDraft.model, 'claude-sonnet');
assert.equal(compared.scripts[1].latestDraft.model, 'gemini-4-hydrogen');

// 7. TTS render CLI rejects unpublished scripts and unknown flags (no --allow-unpublished, no --dryrun)
const unpubRenderFail = runCli(
  RENDERS_CLI,
  ['queue', '--scripts', created.id, '--dry-run'],
  { expectFail: true },
);
assert.match(unpubRenderFail.stderr, /unpublished/i);

const typoDryRunFail = runCli(
  RENDERS_CLI,
  ['queue', '--scripts', 'albireo__sleep__any__dreamy', '--dryrun'],
  { expectFail: true },
);
assert.match(typoDryRunFail.stderr, /Unknown flag: --dryrun/);
assert.equal((await db.collection('renderJobs').get()).size, 0);

const removedFlagFail = runCli(
  RENDERS_CLI,
  ['queue', '--scripts', created.id, '--allow-unpublished', '--dry-run'],
  { expectFail: true },
);
assert.match(removedFlagFail.stderr, /Unknown flag: --allow-unpublished/);

// 8. Publish requires --confirm (and rejects --confirm=false and typoed --ver), then bumps revision
const noConfirmFail = runCli(SCRIPTS_CLI, ['publish', created.id], { expectFail: true });
assert.match(noConfirmFail.stderr, /--confirm/);

const falseConfirmFail = runCli(SCRIPTS_CLI, ['publish', created.id, '--confirm=false'], {
  expectFail: true,
});
assert.match(falseConfirmFail.stderr, /--confirm/);

const typoVerFail = runCli(
  SCRIPTS_CLI,
  ['publish', created.id, '--ver', 'v1', '--confirm'],
  { expectFail: true },
);
assert.match(typoVerFail.stderr, /Unknown flag: --ver/);

const published = runCli(SCRIPTS_CLI, ['publish', created.id, '--confirm']);
assert.equal(published.publishedVersionId, 'v2');
assert.equal(published.revision, 2);

const afterPubHead = ScriptHead.parse((await headSnap.ref.get()).data());
assert.equal(afterPubHead.enabled, true);
assert.equal(afterPubHead.publishedVersionId, 'v2');
assert.equal(afterPubHead.revision, 2);
assert.match(afterPubHead.text, /amber and pale blue/);

// 9. Verify render cache coordinate parity against app-backend's live renderStoragePath
const { renderStoragePath } = await import('../packages/app-backend/lib/render-cache.js');
for (const cluster of TEST_CLUSTERS) {
  const c1 = cliCoords(created.id, afterPubHead.text, cliResolveVoice(cluster, 'en-US'), true);
  const c2 = renderStoragePath(created.id, afterPubHead.text, {
    provider: cluster.provider,
    voice: cluster.voiceName,
    language: 'en-US',
    ...(cluster.provider === 'gemini'
      ? { promptOverride: cluster.promptText }
      : { speed: cluster.speakingRate }),
  });
  assert.equal(c1.textHash, c2.textHash, `textHash mismatch for ${cluster.id}`);
  assert.equal(c1.voiceKey, c2.voiceKey, `voiceKey mismatch for ${cluster.id}`);
  assert.equal(c1.storagePath, c2.path, `storagePath mismatch for ${cluster.id}`);
}

// 10. TTS render CLI summary, dry-run (including --force=false parsing), queue, and job lookup
const summary = runCli(RENDERS_CLI, ['summary']);
assert.equal(summary.enabledScripts, 4);
assert.ok(summary.missingPairs > 0);

const dry = runCli(RENDERS_CLI, ['queue', '--scripts', created.id, '--force=false', '--dry-run']);
assert.equal(dry.dryRun, true);
assert.equal(dry.force, false);
assert.equal(dry.scriptCount, 1);
assert.equal((await db.collection('renderJobs').get()).size, 0);

const queued = runCli(RENDERS_CLI, ['queue', '--scripts', created.id]);
assert.equal(queued.status, 'queued');

const jobSnap = await db.collection('renderJobs').doc(queued.jobId).get();
const parsedJob = RenderJobDoc.parse(jobSnap.data());
assert.equal(parsedJob.status, 'queued');
assert.deepEqual(parsedJob.scriptIds, [created.id]);

const jobStatus = runCli(RENDERS_CLI, ['job', queued.jobId]);
assert.equal(jobStatus.jobId, queued.jobId);
assert.equal(jobStatus.status, 'queued');

// 11. Every audit entry parses cleanly under @nightsky/schema
const auditSnap = await db.collection('auditLog').get();
assert.equal(auditSnap.size, 4); // create, saveDraft, publish, startRenderJob
for (const doc of auditSnap.docs) {
  AuditEntry.parse(doc.data());
}

console.log('✓ All corpus-scripts and corpus-renders emulator assertions passed.');
