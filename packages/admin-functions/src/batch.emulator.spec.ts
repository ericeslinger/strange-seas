/**
 * The "M4 go" flow against the emulator (M17): seed types and defaults, name
 * an object, press go — one run per enabled type on fixture replies, drafts
 * for every type, and refusals when the defaults it leans on are missing.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import { AgentRun, SCRIPT_TYPE_SEED } from '@nightsky/schema';

import {
  Account,
  call,
  createAccount,
  db,
  makeAdmin,
  seedCatalogObject,
} from './testing/emulator.js';

let admin: Account;

const OBJECT = 'sirius'; // seeded into catalogObjects below; variant 'b1' keeps ids clear of other suites

async function waitForRuns(runIds: string[]): Promise<AgentRun[]> {
  const runs: AgentRun[] = [];
  for (const runId of runIds) {
    let done: AgentRun | undefined;
    for (let i = 0; i < 120 && !done; i++) {
      const snapshot = await db.collection('agentRuns').doc(runId).get();
      const status = snapshot.data()?.['status'];
      if (status === 'done' || status === 'error') done = AgentRun.parse(snapshot.data());
      else await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (!done) throw new Error(`run ${runId} did not finish in 60s`);
    runs.push(done);
  }
  return runs;
}

beforeAll(async () => {
  admin = await createAccount('batch-admin');
  await makeAdmin(admin);
  await seedCatalogObject(OBJECT, {
    displayName: 'Sirius',
    constellation: 'Canis Major',
    raHours: 6.75,
    decDegrees: -16.7,
    magnitude: -1.46,
  });
  const now = new Date().toISOString();
  for (const type of SCRIPT_TYPE_SEED) {
    await db
      .collection('scriptTypes')
      .doc(type.id)
      .set({ ...type, updatedAt: now, updatedBy: 'spec' });
  }
  // Two enabled types keeps the fixture batch fast; the fan-out logic is the same.
  for (const type of SCRIPT_TYPE_SEED.slice(2)) {
    await db.collection('scriptTypes').doc(type.id).update({ enabled: false });
  }
  await db.collection('config').doc('scriptgen').set({
    provider: 'anthropic',
    model: 'claude-opus-5',
    updatedAt: now,
    updatedBy: 'spec',
  });
  // The TYPE is the variant segment, so a batch writes one script per type;
  // this suite owns sirius, so the fixed ids cannot collide with other suites.
  await db.recursiveDelete(db.collection('scripts').doc(`${OBJECT}__sleep__any__dreamy`));
  await db.recursiveDelete(db.collection('scripts').doc(`${OBJECT}__sleep__any__historical`));
});

describe('startScriptBatch', () => {
  it('fans the object out into one run per enabled type, all from defaults', async () => {
    const r = await call('startScriptBatch', { objectId: OBJECT }, admin.idToken);
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);
    expect(r.result.runIds).toHaveLength(2); // dreamy + historical enabled

    const runs = await waitForRuns(r.result.runIds);
    expect(runs.map((run) => run.status)).toEqual(['done', 'done']);
    expect(runs.map((run) => run.tag).sort()).toEqual(['dreamy', 'historical']);
    for (const run of runs) {
      expect(run.batchId).toBe(r.result.batchId);
      expect(run.provider).toBe('anthropic');
      expect(run.model).toBe('claude-opus-5');
      // The per-type steer travelled: each run recorded its type's addendum.
      expect(run.typePrompt?.length).toBeGreaterThan(0);
      // One sleep draft per run (N5), keyed by its TYPE — five types must
      // never stack as five versions of one script (the m45 bug, 2026-08-21).
      expect(run.resultScriptIds).toEqual([`${OBJECT}__sleep__any__${run.tag}`]);
    }
    // Distinct scripts, one per type — the whole point of the id scheme.
    const ids = runs.flatMap((run) => run.resultScriptIds);
    expect(new Set(ids).size).toBe(runs.length);
  });

  it('refuses when no defaults exist and none are passed', async () => {
    await db.collection('config').doc('scriptgen').delete();
    const r = await call('startScriptBatch', { objectId: OBJECT }, admin.idToken);
    expect(r.error?.status).toBe('FAILED_PRECONDITION');
    expect(r.error?.message).toContain('defaults');
  });

  it('explicit provider and model rescue a defaults-less batch', async () => {
    const r = await call(
      'startScriptBatch',
      { objectId: OBJECT, types: ['dreamy'], provider: 'gemini', model: 'gemini-2.5-flash' },
      admin.idToken,
    );
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);
    expect(r.result.runIds).toHaveLength(1);
    const [run] = await waitForRuns(r.result.runIds);
    expect(run.provider).toBe('gemini');
  });

  it('refuses a type the registry does not know', async () => {
    const r = await call(
      'startScriptBatch',
      { objectId: OBJECT, types: ['vibes'], provider: 'anthropic', model: 'claude-opus-5' },
      admin.idToken,
    );
    expect(r.error?.status).toBe('FAILED_PRECONDITION');
  });
});
