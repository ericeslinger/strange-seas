/**
 * Seeds the e2e emulator suite: the two personas and a couple of script docs.
 * Idempotent — the suite truncates nothing, it overwrites the same fixed ids.
 * Run by scripts/e2e.sh with the emulator env vars already pointing here.
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

import { E2E_PORTS, PERSONAS, PROJECT } from './personas.js';

process.env['FIREBASE_AUTH_EMULATOR_HOST'] ??= `127.0.0.1:${E2E_PORTS.auth}`;
process.env['FIRESTORE_EMULATOR_HOST'] ??= `127.0.0.1:${E2E_PORTS.firestore}`;

initializeApp({ projectId: PROJECT });
const auth = getAuth();
const db = getFirestore();

async function upsertUser(persona: { uid: string; email: string; password: string }) {
  try {
    await auth.createUser({ uid: persona.uid, email: persona.email, password: persona.password });
  } catch {
    await auth.updateUser(persona.uid, { email: persona.email, password: persona.password });
  }
}

await upsertUser(PERSONAS.ADMIN);
await upsertUser(PERSONAS.INTRUDER);

// The admin gets what tools/bootstrap_admin.mjs would write; the intruder
// deliberately gets nothing.
await auth.setCustomUserClaims(PERSONAS.ADMIN.uid, { admin: true });
await auth.setCustomUserClaims(PERSONAS.INTRUDER.uid, null);
await db.collection('adminGrants').doc(PERSONAS.ADMIN.uid).set({
  uid: PERSONAS.ADMIN.uid,
  grantedBy: 'bootstrap',
  grantedAt: new Date().toISOString(),
  reason: 'e2e seed',
  revoked: false,
});

// A small corpus so the scripts page has rows to show.
const scripts = [
  { id: 'vega__sleep__any__01', objectId: 'vega', title: 'Vega' },
  { id: 'moon__sleep__any__01', objectId: 'moon', title: 'The Moon' },
];
const now = new Date().toISOString();
for (const s of scripts) {
  const text = `A test script about ${s.title}, seeded for the journey suite.`;
  const ref = db.collection('scripts').doc(s.id);
  await ref.set({
    id: s.id,
    objectId: s.objectId,
    mode: 'sleep',
    kind: 'any',
    variant: '01',
    tags: ['dreamy'],
    lang: 'en-US',
    enabled: true,
    revision: 1,
    text,
    title: s.title,
    publishedVersionId: 'v1',
    draftVersionId: 'v1',
    latestVersion: 1,
    createdAt: now,
    createdBy: 'seed',
    updatedAt: now,
    updatedBy: 'seed',
  });
  await ref.collection('versions').doc('v1').set({
    text,
    version: 1,
    prevVersionId: null,
    nextVersionId: null,
    authorKind: 'human',
    createdAt: now,
    createdBy: 'seed',
  });
}

// The four registers, so the Voices page has something to edit.
const clusters = [
  { id: 'fieldnote', label: 'Fieldnote', voiceName: 'Charon' },
  { id: 'deep-field', label: 'Deep field', voiceName: 'Leda' },
  { id: 'far-country', label: 'Far country', voiceName: 'Orus' },
  { id: 'close', label: 'Close', voiceName: 'Aoede' },
];
for (const c of clusters) {
  await db.collection('voiceClusters').doc(c.id).set({
    id: c.id,
    label: c.label,
    description: `${c.label} register, seeded for journeys`,
    provider: 'gemini',
    voiceName: c.voiceName,
    promptText: 'Read gently, for the journey suite.',
    updatedAt: now,
    updatedBy: 'seed',
  });
}

// The script-type registry (M15), from the canonical seed — the Writer and
// Types journeys need real rows.
const { SCRIPT_TYPE_SEED } = await import('@nightsky/schema');
for (const t of SCRIPT_TYPE_SEED) {
  await db.collection('scriptTypes').doc(t.id).set({ ...t, updatedAt: now, updatedBy: 'seed' });
}

console.log('✓ e2e seed complete: ADMIN, INTRUDER, 2 scripts, 4 clusters, 5 types');
