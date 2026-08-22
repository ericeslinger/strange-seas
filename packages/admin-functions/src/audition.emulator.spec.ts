/**
 * previewSynthesis against the emulator suite: fixture audio (nothing paid),
 * cluster resolution with override, metering + the daily cap, storage archive,
 * and the audit trail that explains an expensive afternoon.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import { FIXTURE_MP3_BASE64 } from './fixture-audio.js';
import { Account, call, createAccount, db, makeAdmin } from './testing/emulator.js';

let admin: Account;

const SCRIPT_ID = 'audition__sleep__any__01';
const SCRIPT_TEXT = 'A line seeded for the audition suite.';

beforeAll(async () => {
  admin = await createAccount('audition-admin');
  await makeAdmin(admin);

  await db.collection('scripts').doc(SCRIPT_ID).set({
    id: SCRIPT_ID,
    objectId: 'audition',
    mode: 'sleep',
    lang: 'en-US',
    enabled: true,
    revision: 1,
    text: SCRIPT_TEXT,
  });
  await db.collection('voiceClusters').doc('deep-field').set({
    id: 'deep-field',
    label: 'Deep field',
    description: 'sleep register',
    provider: 'gemini',
    voiceName: 'Leda',
    promptText: 'Low and soft.',
    updatedAt: new Date().toISOString(),
    updatedBy: 'spec',
  });
  await db.collection('config').doc('limits').delete();
});

describe('previewSynthesis', () => {
  it('speaks a script through a cluster, archives it, and meters it', async () => {
    const r = await call(
      'previewSynthesis',
      { scriptId: SCRIPT_ID, clusterId: 'deep-field' },
      admin.idToken,
    );
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);
    expect(r.result.audioBase64).toBe(FIXTURE_MP3_BASE64); // the fixture: no paid API
    expect(r.result.resolved).toMatchObject({
      provider: 'gemini',
      voice: 'Leda',
      promptText: 'Low and soft.',
      characters: SCRIPT_TEXT.length,
    });
    expect(r.result.previewPath).toMatch(new RegExp(`^previews/${admin.uid}/`));

    const day = new Date().toISOString().slice(0, 10);
    const usage = await db
      .collection('adminUsage').doc(admin.uid).collection('days').doc(day).get();
    expect(usage.data()?.['auditionCharacters']).toBe(SCRIPT_TEXT.length);

    const audit = await db
      .collection('auditLog')
      .where('action', '==', 'audition')
      .where('actorUid', '==', admin.uid)
      .get();
    expect(audit.size).toBe(1);
    expect(audit.docs[0].data()['after']).toMatchObject({
      voice: 'Leda',
      clusterId: 'deep-field',
    });

    // The replayable record: unlike the audit row, it carries the words and
    // every resolved setting, so the Audition page can list the last month.
    const history = await db
      .collection('auditionHistory')
      .where('createdBy', '==', admin.uid)
      .where('scriptId', '==', SCRIPT_ID)
      .get();
    expect(history.size).toBe(1);
    expect(history.docs[0].data()).toMatchObject({
      text: SCRIPT_TEXT,
      clusterId: 'deep-field',
      provider: 'gemini',
      voice: 'Leda',
      promptText: 'Low and soft.',
      characters: SCRIPT_TEXT.length,
    });
    expect(history.docs[0].data()['previewPath']).toBe(r.result.previewPath);
  });

  it('a style override replaces the cluster prompt, resolved values in the response', async () => {
    const r = await call(
      'previewSynthesis',
      { scriptId: SCRIPT_ID, clusterId: 'deep-field', stylePromptOverride: 'Colder. Flatter.' },
      admin.idToken,
    );
    expect(r.result?.resolved.promptText, JSON.stringify(r.error)).toBe('Colder. Flatter.');
  });

  it('speaks raw text through explicit params — the admin-only liberty', async () => {
    const r = await call(
      'previewSynthesis',
      {
        rawText: 'Any words at all, which is the point.',
        voiceParams: { provider: 'chirp', voice: 'en-US-Chirp3-HD-Leda', speed: 0.9 },
      },
      admin.idToken,
    );
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);
    expect(r.result.resolved.speed).toBe(0.9);
  });

  it('enforces the daily cap from config/limits, atomically', async () => {
    const spender = await createAccount('audition-spender');
    await makeAdmin(spender);
    await db.collection('config').doc('limits').set({ auditionDailyChars: 50 });
    try {
      const first = await call(
        'previewSynthesis',
        { rawText: 'x'.repeat(40), voiceParams: { provider: 'gemini', voice: 'Leda' } },
        spender.idToken,
      );
      expect(first.result?.ok, JSON.stringify(first.error)).toBe(true);
      expect(first.result.remainingDailyChars).toBe(10);

      const second = await call(
        'previewSynthesis',
        { rawText: 'x'.repeat(20), voiceParams: { provider: 'gemini', voice: 'Leda' } },
        spender.idToken,
      );
      expect(second.error?.status).toBe('RESOURCE_EXHAUSTED');

      // The refused request reserved nothing.
      const day = new Date().toISOString().slice(0, 10);
      const usage = await db
        .collection('adminUsage').doc(spender.uid).collection('days').doc(day).get();
      expect(usage.data()?.['auditionCharacters']).toBe(40);
    } finally {
      await db.collection('config').doc('limits').delete();
    }
  });

  it('refuses an unseeded cluster with a pointer at the seed tool', async () => {
    const r = await call(
      'previewSynthesis',
      { rawText: 'words', clusterId: 'fieldnote' },
      admin.idToken,
    );
    expect(r.error?.status).toBe('FAILED_PRECONDITION');
    expect(r.error?.message).toContain('seed_clusters');
  });
});
