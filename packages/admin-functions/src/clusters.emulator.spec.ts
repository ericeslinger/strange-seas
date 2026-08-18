/** upsertVoiceCluster against the emulator: history, audit, and the gemini-prompt rule. */
import { beforeAll, describe, expect, it } from 'vitest';

import { VoiceCluster, VoiceClusterHistoryEntry } from '@nightsky/schema';

import { Account, call, createAccount, db, makeAdmin } from './testing/emulator.js';

let admin: Account;

const first = {
  id: 'far-country',
  label: 'Far country',
  description: 'distant register',
  provider: 'gemini',
  voiceName: 'Orus',
  promptText: 'Read slowly, from very far away.',
};

beforeAll(async () => {
  admin = await createAccount('cluster-admin');
  await makeAdmin(admin);
  await db.recursiveDelete(db.collection('voiceClusters').doc('far-country'));
});

describe('upsertVoiceCluster', () => {
  it('creates a cluster with server-written provenance', async () => {
    const r = await call('upsertVoiceCluster', first, admin.idToken);
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);

    const stored = VoiceCluster.parse(
      (await db.collection('voiceClusters').doc('far-country').get()).data(),
    );
    expect(stored.voiceName).toBe('Orus');
    expect(stored.updatedBy).toBe(admin.uid);
  });

  it('a remap keeps the old value in history', async () => {
    const r = await call(
      'upsertVoiceCluster',
      { ...first, voiceName: 'Leda', promptText: 'Slower still.' },
      admin.idToken,
    );
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);

    const history = await db
      .collection('voiceClusters').doc('far-country').collection('history').get();
    expect(history.size).toBe(1);
    const entry = VoiceClusterHistoryEntry.parse(history.docs[0].data());
    expect(entry.previous.voiceName).toBe('Orus');
    expect(entry.replacedBy).toBe(admin.uid);

    const audit = await db
      .collection('auditLog')
      .where('target', '==', 'far-country')
      .where('action', '==', 'cluster.update')
      .get();
    expect(audit.size).toBeGreaterThanOrEqual(2);
  });

  it('refuses a promptless gemini cluster', async () => {
    const r = await call(
      'upsertVoiceCluster',
      { ...first, promptText: '   ' },
      admin.idToken,
    );
    expect(r.error?.status).toBe('INVALID_ARGUMENT');
  });

  it('accepts a chirp cluster with a rate and no prompt', async () => {
    const r = await call(
      'upsertVoiceCluster',
      {
        id: 'close',
        label: 'Close',
        description: 'chirp fallback',
        provider: 'chirp',
        voiceName: 'en-US-Chirp3-HD-Leda',
        speakingRate: 0.85,
      },
      admin.idToken,
    );
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);
  });
});
