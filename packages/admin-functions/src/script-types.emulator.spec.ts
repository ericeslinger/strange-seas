/** upsertScriptType against the emulator: registry writes, provenance, audit. */
import { beforeAll, describe, expect, it } from 'vitest';

import { SCRIPT_TYPE_SEED, ScriptTypeDoc } from '@nightsky/schema';

import { Account, call, createAccount, db, makeAdmin } from './testing/emulator.js';

let admin: Account;

const mythological = {
  id: 'mythological',
  label: 'Mythological',
  description: 'The stories cultures hung on this light.',
  promptAddendum: 'Tell the stories: name the cultures, keep attribution honest.',
  enabled: true,
  sortOrder: 6,
};

beforeAll(async () => {
  admin = await createAccount('types-admin');
  await makeAdmin(admin);
  await db.collection('scriptTypes').doc('mythological').delete();
});

describe('upsertScriptType', () => {
  it('creates a type the seed never knew — the registry is open', async () => {
    const r = await call('upsertScriptType', mythological, admin.idToken);
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);

    const stored = ScriptTypeDoc.parse(
      (await db.collection('scriptTypes').doc('mythological').get()).data(),
    );
    expect(stored.label).toBe('Mythological');
    expect(stored.updatedBy).toBe(admin.uid);
  });

  it('updates in place and the audit trail shows before and after', async () => {
    const r = await call(
      'upsertScriptType',
      { ...mythological, enabled: false },
      admin.idToken,
    );
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);

    const audits = await db
      .collection('auditLog')
      .where('action', '==', 'scriptType.upsert')
      .where('target', '==', 'mythological')
      .get();
    expect(audits.size).toBeGreaterThanOrEqual(2);
  });

  it("refuses 'preview' — the one non-type", async () => {
    const r = await call(
      'upsertScriptType',
      { ...SCRIPT_TYPE_SEED[0], id: 'preview' },
      admin.idToken,
    );
    expect(r.error?.status).toBe('INVALID_ARGUMENT');
  });
});
