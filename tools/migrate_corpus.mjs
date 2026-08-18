#!/usr/bin/env node
/**
 * One-time migration to the versioned corpus model (frontend/PLAN.md §6, §8/M5).
 *
 * For every scripts/{id} head doc that predates the console (no `latestVersion`),
 * create versions/v1 from its current text and set the pointers. The app-facing
 * fields — text, revision, enabled, lang — are left byte-for-byte untouched, so
 * no phone notices anything happened.
 *
 *   node tools/migrate_corpus.mjs --emulator     # against the local suite
 *   node tools/migrate_corpus.mjs                # against prod (needs gcloud ADC)
 *
 * Idempotent: migrated docs are skipped, so re-running is safe.
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const PROJECT = 'narrated-night-sky';

if (process.argv.includes('--emulator')) {
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
}

initializeApp({ projectId: PROJECT });
const db = getFirestore();

const now = new Date().toISOString();
const heads = await db.collection('scripts').get();
let migrated = 0;
let skipped = 0;

for (const doc of heads.docs) {
  const data = doc.data();
  if (typeof data.latestVersion === 'number') {
    skipped += 1;
    continue;
  }
  const batch = db.batch();
  batch.set(doc.ref.collection('versions').doc('v1'), {
    text: data.text,
    version: 1,
    prevVersionId: null,
    nextVersionId: null,
    authorKind: 'human',
    createdAt: now,
    createdBy: 'migration',
    notes: 'imported from the pre-console corpus (content/scripts/)',
  });
  batch.update(doc.ref, {
    title: data.title || doc.id,
    publishedVersionId: 'v1',
    draftVersionId: 'v1',
    latestVersion: 1,
    createdAt: now,
    createdBy: 'migration',
    updatedAt: now,
    updatedBy: 'migration',
  });
  await batch.commit();
  migrated += 1;
  console.log(`  migrated ${doc.id}`);
}

console.log(`✓ ${migrated} migrated, ${skipped} already versioned`);
