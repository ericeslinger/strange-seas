#!/usr/bin/env node
/**
 * Mirrors the voice clusters from Firestore into content/voice-clusters.json, the way
 * tools/export_scripts.mjs mirrors the corpus (frontend/PLAN.md §3.1). Firestore stays the
 * source of truth; git holds the history and the safety net.
 *
 *   node tools/export_clusters.mjs               # against prod (gcloud ADC)
 *   node tools/export_clusters.mjs --emulator    # against the local suite
 *   node tools/export_clusters.mjs --out=FILE    # somewhere else (verification)
 *
 * Why this exists: the cluster prompts are tuned by ear over many sittings, they live in four
 * Firestore documents, and nothing else in the repo records them. One bad save in the console
 * loses work that took an evening to find and cannot be re-derived — the whole point of a
 * register is that it sounded right, not that it followed a rule. Run it after a tuning
 * session and commit the result.
 *
 * Deliberately not a restore tool. Writing these back is what `upsertVoiceCluster` is for: it
 * validates and it audit-logs, and a script that bypassed both would be the fastest way to put
 * a malformed cluster into prod. To roll back, read the diff and re-enter the wording.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const PROJECT = 'narrated-night-sky';
const outArg = process.argv.find((a) => a.startsWith('--out='));
const OUT_FILE = outArg
  ? resolve(outArg.slice('--out='.length))
  : resolve(import.meta.dirname, '../content/voice-clusters.json');

if (process.argv.includes('--emulator')) {
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
}

initializeApp({ projectId: PROJECT });
const db = getFirestore();

const snapshot = await db.collection('voiceClusters').get();
const clusters = snapshot.docs
  // The history subcollection rides along in Firestore; the mirror is the current state only.
  .map((doc) => ({ id: doc.id, ...doc.data() }))
  .sort((a, b) => a.id.localeCompare(b.id));

if (clusters.length === 0) {
  console.error('✗ no voiceClusters found — refusing to write an empty mirror over a good one.');
  process.exit(1);
}

// Sorted keys and a trailing newline: this file exists to be diffed, and a diff that moves
// because Firestore returned its fields in another order is a diff nobody can read.
const ordered = clusters.map((c) =>
  Object.fromEntries(Object.keys(c).sort().map((k) => [k, c[k]])),
);
writeFileSync(OUT_FILE, `${JSON.stringify(ordered, null, 2)}\n`);

console.log(`✓ mirrored ${clusters.length} voice clusters to ${OUT_FILE}`);
for (const c of clusters) {
  console.log(`    ${c.id.padEnd(14)} ${String(c.provider).padEnd(7)} ${c.voiceName}`);
}
