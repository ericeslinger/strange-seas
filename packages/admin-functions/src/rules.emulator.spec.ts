/**
 * firestore.rules, proven (frontend/PLAN.md §9): non-admin reads denied, admin
 * reads allowed, and client writes denied on every collection INCLUDING as an
 * admin — writes only ever happen through callables.
 */
import { readFileSync } from 'node:fs';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collectionGroup, doc, getDoc, getDocs, query, setDoc } from 'firebase/firestore';
import { afterAll, beforeAll, describe, it } from 'vitest';

// Its own project id so this suite's data can never collide with the callable
// specs sharing the emulator process.
const PROJECT = 'nightsky-rules-spec';

const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
const [host, port] = firestoreHost.split(':');

// One representative document path per protected collection, subcollections included.
const ADMIN_READABLE = [
  'scripts/vega__sleep__any__01',
  'scripts/vega__sleep__any__01/versions/v1',
  'voiceClusters/far-country',
  'voiceClusters/far-country/history/h1',
  'adminGrants/uid-1',
  'auditLog/entry-1',
  'usage/uid-1/months/2026-08',
  'adminUsage/uid-1/days/2026-08-17',
  'agentRuns/run-1',
  'auditionHistory/entry-1',
  'config/limits',
  'catalogObjects/m1',
  'research/vega/sources/wikipedia',
  'ttsRenders/vega__sleep__any__01__0123456789abcdef__fedcba9876543210',
  'renderJobs/job-1',
  'oauthGrants/grant-1',
];

// Collections invisible even to admins: anything unlisted, plus sensitive OAuth
// collections holding client secrets, code hashes, and token hashes (Admin SDK only).
const UNLISTED = [
  'somethingElse/doc-1',
  'oauthClients/mcp_1',
  'oauthCodes/hash-1',
  'oauthTokens/hash-1',
];

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: {
      rules: readFileSync(new URL('../../../firestore.rules', import.meta.url), 'utf8'),
      host,
      port: Number(port),
    },
  });
});

afterAll(async () => {
  await env.cleanup();
});

describe.each(ADMIN_READABLE)('%s', (path) => {
  it('is readable by an admin', async () => {
    const ctx = env.authenticatedContext('admin-uid', { admin: true });
    await assertSucceeds(getDoc(doc(ctx.firestore(), path)));
  });

  it('is not readable by a signed-in non-admin', async () => {
    const ctx = env.authenticatedContext('user-uid');
    await assertFails(getDoc(doc(ctx.firestore(), path)));
  });

  it('is not readable anonymously', async () => {
    const ctx = env.unauthenticatedContext();
    await assertFails(getDoc(doc(ctx.firestore(), path)));
  });

  it('is not writable even by an admin', async () => {
    const ctx = env.authenticatedContext('admin-uid', { admin: true });
    await assertFails(setDoc(doc(ctx.firestore(), path), { sneaky: true }));
  });
});

// The Spend panel's collection-group queries (months, days) authorize against a
// group pattern, not the per-path rules — so they get their own proof.
describe.each(['months', 'days'])('collectionGroup(%s)', (group) => {
  it('is queryable by an admin', async () => {
    const ctx = env.authenticatedContext('admin-uid', { admin: true });
    await assertSucceeds(getDocs(query(collectionGroup(ctx.firestore(), group))));
  });

  it('is refused for a signed-in non-admin', async () => {
    const ctx = env.authenticatedContext('user-uid');
    await assertFails(getDocs(query(collectionGroup(ctx.firestore(), group))));
  });
});

describe.each(UNLISTED)('%s (unlisted collection)', (path) => {
  it('is invisible even to admins', async () => {
    const ctx = env.authenticatedContext('admin-uid', { admin: true });
    await assertFails(getDoc(doc(ctx.firestore(), path)));
    await assertFails(setDoc(doc(ctx.firestore(), path), { sneaky: true }));
  });
});
