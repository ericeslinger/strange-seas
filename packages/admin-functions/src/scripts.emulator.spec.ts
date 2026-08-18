/**
 * The script lifecycle against the emulator: create → draft → publish →
 * metadata → rollback, with the revision trap asserted at every step —
 * `revision` moves on publish/rollback and NEVER on anything else.
 */
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { beforeAll, describe, expect, it } from 'vitest';

import { ScriptHead, ScriptVersion } from '@nightsky/schema';

const PROJECT = 'narrated-night-sky';
const FUNCTIONS = process.env.FUNCTIONS_EMULATOR_ORIGIN ?? 'http://127.0.0.1:5001';
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099';
const base = `${FUNCTIONS}/${PROJECT}/us-central1`;

process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
if (getApps().length === 0) {
  initializeApp({ projectId: PROJECT });
}
const db = getFirestore();

let idToken = '';
let adminUid = '';

async function call(name: string, data: unknown): Promise<any> {
  const response = await fetch(`${base}/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ data }),
  });
  return response.json();
}

const SCRIPT_ID = 'lifecycle__sleep__any__01';

function createPayload() {
  return {
    id: SCRIPT_ID,
    objectId: 'lifecycle',
    mode: 'sleep',
    kind: 'any',
    variant: '01',
    tags: ['dreamy'],
    lang: 'en-US',
    title: 'The lifecycle test object',
    text: 'Version one of the lifecycle script.',
  };
}

async function head() {
  return ScriptHead.parse((await db.collection('scripts').doc(SCRIPT_ID).get()).data());
}
async function version(id: string) {
  const snapshot = await db.collection('scripts').doc(SCRIPT_ID)
    .collection('versions').doc(id).get();
  return snapshot.exists ? ScriptVersion.parse(snapshot.data()) : null;
}

beforeAll(async () => {
  const email = `lifecycle-admin-${Date.now()}@example.com`;
  const signUp = await fetch(
    `http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=any`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'password123', returnSecureToken: true }),
    },
  ).then((r) => r.json() as any);
  adminUid = signUp.localId;
  await getAuth().setCustomUserClaims(adminUid, { admin: true });
  await db.collection('adminGrants').doc(adminUid).set({
    uid: adminUid,
    grantedBy: 'spec',
    grantedAt: new Date().toISOString(),
    reason: 'lifecycle spec',
    revoked: false,
  });
  const signIn = await fetch(
    `http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=any`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'password123', returnSecureToken: true }),
    },
  ).then((r) => r.json() as any);
  idToken = signIn.idToken;

  await db.recursiveDelete(db.collection('scripts').doc(SCRIPT_ID));
});

describe('the script lifecycle', () => {
  it('create: version 1 exists, and the app cannot see the script yet', async () => {
    const r = await call('createScript', createPayload());
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);

    const h = await head();
    expect(h.enabled).toBe(false); // invisible until first publish
    expect(h.publishedVersionId).toBeNull();
    expect(h.draftVersionId).toBe('v1');
    expect(h.revision).toBe(1);
    expect((await version('v1'))?.text).toBe('Version one of the lifecycle script.');
  });

  it('refuses a duplicate id', async () => {
    const r = await call('createScript', createPayload());
    expect(r.error?.status).toBe('ALREADY_EXISTS');
  });

  it('saveDraft: new version, both pointers, revision untouched', async () => {
    const r = await call('saveDraft', {
      id: SCRIPT_ID,
      text: 'Version two of the lifecycle script.',
      notes: 'second draft',
    });
    expect(r.result?.versionId).toBe('v2');

    const h = await head();
    expect(h.draftVersionId).toBe('v2');
    expect(h.latestVersion).toBe(2);
    expect(h.revision).toBe(1); // a draft is not a publish
    expect(h.publishedVersionId).toBeNull();

    const v1 = await version('v1');
    const v2 = await version('v2');
    expect(v2?.prevVersionId).toBe('v1');
    expect(v1?.nextVersionId).toBe('v2'); // the once-written forward pointer
    expect(v2?.nextVersionId).toBeNull();
  });

  it('publish: head text moves, revision bumps, script becomes audible', async () => {
    const r = await call('publishScript', { id: SCRIPT_ID });
    expect(r.result?.revision, JSON.stringify(r.error)).toBe(2);

    const h = await head();
    expect(h.publishedVersionId).toBe('v2');
    expect(h.text).toBe('Version two of the lifecycle script.');
    expect(h.enabled).toBe(true);
  });

  it('metadata edit: anything may change EXCEPT text and revision', async () => {
    const r = await call('updateScriptMetadata', {
      id: SCRIPT_ID,
      title: 'Renamed without a bill',
      tags: ['dreamy', 'scientific'],
    });
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);

    const h = await head();
    expect(h.title).toBe('Renamed without a bill');
    expect(h.revision).toBe(2); // THE assertion this suite exists for
    expect(h.text).toBe('Version two of the lifecycle script.');
  });

  it('rollback: an earlier version publishes forward — revision bumps again', async () => {
    const r = await call('rollbackScript', { id: SCRIPT_ID, versionId: 'v1' });
    expect(r.result?.revision, JSON.stringify(r.error)).toBe(3);

    const h = await head();
    expect(h.publishedVersionId).toBe('v1');
    expect(h.text).toBe('Version one of the lifecycle script.');
    expect(h.draftVersionId).toBe('v2'); // rollback does not eat the draft
  });

  it('setScriptEnabled: silences without touching revision, and survives a publish', async () => {
    await call('setScriptEnabled', { id: SCRIPT_ID, enabled: false });
    expect((await head()).enabled).toBe(false);
    expect((await head()).revision).toBe(3);

    // A deliberate disable is not undone by publishing new words.
    const r = await call('publishScript', { id: SCRIPT_ID, versionId: 'v2' });
    expect(r.result?.revision).toBe(4);
    expect((await head()).enabled).toBe(false);
  });

  it('audits every mutation', async () => {
    const audit = await db.collection('auditLog').where('target', '==', SCRIPT_ID).get();
    const actions = audit.docs.map((d) => d.data()['action']).sort();
    expect(actions).toEqual(
      [
        'script.create',
        'script.saveDraft',
        'script.publish',
        'script.publish',
        'script.rollback',
        'script.updateMetadata',
        'script.setEnabled',
      ].sort(),
    );
  });

  it('refuses drafts against an unmigrated head', async () => {
    await db.collection('scripts').doc('legacy__sleep__any__01').set({
      id: 'legacy__sleep__any__01',
      text: 'A legacy head with no versions.',
      enabled: true,
      revision: 1,
      lang: 'en-US',
    });
    const r = await call('saveDraft', { id: 'legacy__sleep__any__01', text: 'new words' });
    expect(r.error?.status).toBe('FAILED_PRECONDITION');
    expect(r.error?.message).toContain('migrate_corpus');
  });
});
