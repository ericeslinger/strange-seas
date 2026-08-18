/**
 * The admin callables over HTTP against the emulator suite — everything the unit
 * boundary spec cannot cover: real tokens with real claims, the grant re-read on
 * write paths, and the Firestore side effects (grant docs, audit entries).
 */
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { beforeAll, describe, expect, it } from 'vitest';

import { AdminGrant } from '@nightsky/schema';

const PROJECT = 'narrated-night-sky';
const FUNCTIONS = process.env.FUNCTIONS_EMULATOR_ORIGIN ?? 'http://127.0.0.1:5001';
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099';
const base = `${FUNCTIONS}/${PROJECT}/us-central1`;

// The Admin SDK talks to the emulators through the env vars emulators:exec sets;
// the fallbacks make a bare `vitest run` against hand-started emulators work too.
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
if (getApps().length === 0) {
  initializeApp({ projectId: PROJECT });
}
const adminAuth = getAuth();
const db = getFirestore();

interface Account {
  uid: string;
  email: string;
  idToken: string;
}

async function authRest(endpoint: string, body: unknown): Promise<any> {
  const response = await fetch(
    `http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:${endpoint}?key=any`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  const json = (await response.json()) as any;
  if (!response.ok) throw new Error(`auth emulator ${endpoint}: ${JSON.stringify(json)}`);
  return json;
}

async function createAccount(name: string): Promise<Account> {
  const email = `${name}-${Date.now()}@example.com`;
  const r = await authRest('signUp', { email, password: 'password123', returnSecureToken: true });
  return { uid: r.localId, email, idToken: r.idToken };
}

/** Sign in again — claims only reach the ID token minted after they were set. */
async function refreshToken(account: Account): Promise<void> {
  const r = await authRest('signInWithPassword', {
    email: account.email,
    password: 'password123',
    returnSecureToken: true,
  });
  account.idToken = r.idToken;
}

async function makeAdmin(account: Account, withGrantDoc = true): Promise<void> {
  await adminAuth.setCustomUserClaims(account.uid, { admin: true });
  if (withGrantDoc) {
    const grant: AdminGrant = {
      uid: account.uid,
      grantedBy: 'spec',
      grantedAt: new Date().toISOString(),
      reason: 'emulator spec setup',
      revoked: false,
    };
    await db.collection('adminGrants').doc(account.uid).set(grant);
  }
  await refreshToken(account);
}

async function call(name: string, data: unknown, token: string | null): Promise<{
  httpStatus: number;
  result?: any;
  error?: { message?: string; status?: string };
}> {
  const response = await fetch(`${base}/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ data }),
  });
  const body = (await response.json()) as any;
  return { httpStatus: response.status, ...body };
}

let admin: Account;
let bystander: Account;

beforeAll(async () => {
  admin = await createAccount('admin');
  await makeAdmin(admin);
  bystander = await createAccount('bystander');
});

describe('the admin gate', () => {
  it('refuses an anonymous caller', async () => {
    const r = await call('setAdminGrant', { uid: 'x', admin: true, reason: 'r' }, null);
    expect(r.error?.status).toBe('UNAUTHENTICATED');
  });

  it('refuses a signed-in account with no claim', async () => {
    const r = await call('setAdminGrant', { uid: 'x', admin: true, reason: 'r' }, bystander.idToken);
    expect(r.error?.status).toBe('PERMISSION_DENIED');
  });

  it('refuses a claim whose grant doc is missing — the stale-claim backstop', async () => {
    // A valid ID token carrying admin:true, but no adminGrants doc behind it: exactly
    // the state of a revoked admin inside the token's remaining lifetime.
    const stale = await createAccount('stale');
    await adminAuth.setCustomUserClaims(stale.uid, { admin: true });
    await refreshToken(stale);
    const r = await call('setAdminGrant', { uid: 'x', admin: true, reason: 'r' }, stale.idToken);
    expect(r.error?.status).toBe('PERMISSION_DENIED');
  });
});

describe('setAdminGrant', () => {
  it('grants: writes the claim, the grant doc, and an audit entry', async () => {
    const target = await createAccount('target');
    const r = await call(
      'setAdminGrant',
      { uid: target.uid, admin: true, reason: 'second pair of hands' },
      admin.idToken,
    );
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);

    const user = await adminAuth.getUser(target.uid);
    expect(user.customClaims?.admin).toBe(true);

    const doc = await db.collection('adminGrants').doc(target.uid).get();
    const grant = AdminGrant.parse(doc.data());
    expect(grant.grantedBy).toBe(admin.uid);
    expect(grant.revoked).toBe(false);

    const audit = await db
      .collection('auditLog')
      .where('target', '==', target.uid)
      .where('action', '==', 'grant.set')
      .get();
    expect(audit.size).toBeGreaterThan(0);
  });

  it('revokes: clears the claim, marks the doc, kills refresh tokens', async () => {
    const target = await createAccount('revokee');
    await call('setAdminGrant', { uid: target.uid, admin: true, reason: 'temp' }, admin.idToken);
    const before = (await adminAuth.getUser(target.uid)).tokensValidAfterTime;

    // tokensValidAfterTime has second granularity; without this the revocation
    // timestamp can land in the same second as account creation and look unchanged.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const r = await call(
      'setAdminGrant',
      { uid: target.uid, admin: false, reason: 'left project' },
      admin.idToken,
    );
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);

    const user = await adminAuth.getUser(target.uid);
    expect(user.customClaims?.admin).toBeUndefined();
    expect(user.tokensValidAfterTime).not.toBe(before);

    const grant = AdminGrant.parse(
      (await db.collection('adminGrants').doc(target.uid).get()).data(),
    );
    expect(grant.revoked).toBe(true);
    expect(grant.revokedBy).toBe(admin.uid);
  });

  it('refuses self-revocation', async () => {
    const r = await call(
      'setAdminGrant',
      { uid: admin.uid, admin: false, reason: 'oops' },
      admin.idToken,
    );
    expect(r.error?.status).toBe('FAILED_PRECONDITION');
  });
});
