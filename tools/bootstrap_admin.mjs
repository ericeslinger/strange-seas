#!/usr/bin/env node
/**
 * The first admin grant (frontend/PLAN.md §7).
 *
 * Nobody can grant themselves the first claim — setAdminGrant requires an admin
 * caller, so the chain has to start out-of-band. This script writes the same
 * three things the callable writes (custom claim, adminGrants doc, audit entry)
 * with grantedBy 'bootstrap', using Application Default Credentials.
 *
 *   node tools/bootstrap_admin.mjs eric@example.com          # against prod (needs gcloud ADC)
 *   node tools/bootstrap_admin.mjs some-uid --emulator       # against the local emulator suite
 *
 * Same shape as the existing "sign in once BEFORE disabling sign-ups" warning:
 * run this once, before you need it, and keep it documented. It is also the
 * recovery path if the last grant is ever revoked by mistake.
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const PROJECT = 'narrated-night-sky';

const args = process.argv.slice(2);
const emulator = args.includes('--emulator');
const who = args.find((a) => !a.startsWith('--'));
if (!who) {
  console.error('usage: node tools/bootstrap_admin.mjs <email-or-uid> [--emulator]');
  process.exit(2);
}

if (emulator) {
  process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
}

initializeApp({ projectId: PROJECT });
const auth = getAuth();
const db = getFirestore();

const user = who.includes('@') ? await auth.getUserByEmail(who) : await auth.getUser(who);
const now = new Date().toISOString();

await auth.setCustomUserClaims(user.uid, { admin: true });
await db.collection('adminGrants').doc(user.uid).set({
  uid: user.uid,
  grantedBy: 'bootstrap',
  grantedAt: now,
  reason: `bootstrap grant for ${user.email ?? user.uid}`,
  revoked: false,
});
await db.collection('auditLog').add({
  actorUid: 'bootstrap',
  action: 'grant.set',
  target: user.uid,
  after: { admin: true, reason: 'bootstrap' },
  at: now,
});

console.log(`✓ ${user.email ?? user.uid} (${user.uid}) is an admin${emulator ? ' [emulator]' : ''}`);
console.log('  The claim reaches the browser on their next sign-in or token refresh.');
