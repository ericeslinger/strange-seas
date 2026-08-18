#!/usr/bin/env node
/**
 * Seeds the script-type registry (frontend/PLAN.md §8/M15, decision 15) from
 * the canonical seed list in @nightsky/schema — the four registers the corpus
 * already uses plus 'artistic'. Existing types are left alone: this only
 * fills gaps, so re-running never stomps prompt tuning done in the console.
 *
 *   node tools/seed_script_types.mjs [--emulator]
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import { SCRIPT_TYPE_SEED } from '@nightsky/schema';

const PROJECT = 'narrated-night-sky';

if (process.argv.includes('--emulator')) {
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
}

initializeApp({ projectId: PROJECT });
const db = getFirestore();
const now = new Date().toISOString();

let seeded = 0;
for (const type of SCRIPT_TYPE_SEED) {
  const ref = db.collection('scriptTypes').doc(type.id);
  if ((await ref.get()).exists) continue;
  await ref.set({ ...type, updatedAt: now, updatedBy: 'seed' });
  seeded += 1;
}
console.log(`✓ ${seeded} script types seeded, ${SCRIPT_TYPE_SEED.length - seeded} already present`);
