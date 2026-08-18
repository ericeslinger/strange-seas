#!/usr/bin/env node
/**
 * Seeds the four voice clusters with starting values (frontend/PLAN.md §8/M8).
 * The prompts are lifted from the style presets that won the 2026-08-16
 * listening test (functions/src/providers.ts); the voices are reasonable Gemini
 * defaults for Eric to retune by ear from the console. Existing clusters are
 * left alone — this only fills gaps, so re-running never stomps tuning.
 *
 *   node tools/seed_clusters.mjs [--emulator]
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

const CLUSTERS = [
  {
    id: 'fieldnote',
    label: 'Fieldnote',
    description: 'The default register: unhurried, warm, certain. Planetarium narration.',
    provider: 'gemini',
    voiceName: 'Charon',
    promptText:
      'Read the following as a planetarium narrator: unhurried, warm, and certain, with the ' +
      'quiet authority of someone describing something they love. Let the sentences breathe.',
  },
  {
    id: 'deep-field',
    label: 'Deep field',
    description: 'For someone drifting off: low, soft, easing downward.',
    provider: 'gemini',
    voiceName: 'Leda',
    promptText:
      'Read the following to someone who is drifting off. Low, soft, and calm, easing gently ' +
      'downward toward the end. Never bright or emphatic, but keep it moving — do not draw it out.',
  },
  {
    id: 'far-country',
    label: 'Far country',
    description: 'Distant and slow, for deep-sky objects and long light-travel times.',
    provider: 'gemini',
    voiceName: 'Orus',
    promptText:
      'Read the following slowly and quietly, as though describing something impossibly far ' +
      'away, with wonder held in check. Long horizons, no urgency.',
  },
  {
    id: 'close',
    label: 'Close',
    description: 'Soft whisper-adjacent register, close and intimate.',
    provider: 'gemini',
    voiceName: 'Aoede',
    promptText:
      'Read the following in a soft whisper, close and intimate, as though not wanting to wake ' +
      'anyone else in the room. Keep it slow and breathy throughout.',
  },
];

let seeded = 0;
for (const cluster of CLUSTERS) {
  const ref = db.collection('voiceClusters').doc(cluster.id);
  if ((await ref.get()).exists) continue;
  await ref.set({ ...cluster, updatedAt: now, updatedBy: 'seed' });
  seeded += 1;
}
console.log(`✓ ${seeded} clusters seeded, ${CLUSTERS.length - seeded} already present`);
