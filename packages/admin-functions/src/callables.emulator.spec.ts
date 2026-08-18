/**
 * The admin callables over HTTP against the emulator suite — everything the unit
 * boundary spec cannot cover: real tokens with real claims, the grant re-read on
 * write paths, and the Firestore side effects (grant docs, audit entries).
 */
import { beforeAll, describe, expect, it } from 'vitest';

import { AdminGrant } from '@nightsky/schema';

import {
  Account,
  adminAuth,
  call,
  createAccount,
  db,
  makeAdmin,
  refreshToken,
} from './testing/emulator.js';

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

  it('updateConfigLimits writes the limits doc and audits it', async () => {
    const r = await call(
      'updateConfigLimits',
      { auditionDailyChars: 75_000, monthlyBudgetWarnUsd: 25 },
      admin.idToken,
    );
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);

    const limits = (await db.collection('config').doc('limits').get()).data();
    expect(limits?.['auditionDailyChars']).toBe(75_000);
    expect(limits?.['updatedBy']).toBe(admin.uid);

    const audit = await db
      .collection('auditLog')
      .where('action', '==', 'config.updateLimits')
      .get();
    expect(audit.size).toBeGreaterThan(0);

    // Leave no cap behind for the audition suite's own cap tests.
    await db.collection('config').doc('limits').delete();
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
