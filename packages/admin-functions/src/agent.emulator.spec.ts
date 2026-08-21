/**
 * The scriptwriting harness against the emulator: startScriptRun queues a run,
 * the Firestore trigger executes every stage on fixture replies (no key, no
 * cent), and the output is exactly two agent-authored DRAFTS — a new script is
 * created disabled, and nothing is published.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import { AgentRun, DEFAULT_PIPELINE, ScriptHead, ScriptVersion } from '@nightsky/schema';

import {
  Account,
  call,
  createAccount,
  db,
  makeAdmin,
  seedCatalogObject,
} from './testing/emulator.js';

let admin: Account;

const OBJECT = 'polaris'; // seeded into catalogObjects below; variant 'e2' avoids collisions

async function waitForRun(runId: string): Promise<AgentRun> {
  for (let i = 0; i < 60; i++) {
    const snapshot = await db.collection('agentRuns').doc(runId).get();
    const status = snapshot.data()?.['status'];
    if (status === 'done' || status === 'error') {
      return AgentRun.parse(snapshot.data());
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('run did not finish in 30s');
}

beforeAll(async () => {
  admin = await createAccount('agent-admin');
  await makeAdmin(admin);
  await seedCatalogObject(OBJECT);
  await db.recursiveDelete(db.collection('scripts').doc(`${OBJECT}__sleep__any__e2`));
  await db.recursiveDelete(db.collection('scripts').doc(`${OBJECT}__stargazing__any__e2`));
});

describe('startScriptRun', () => {
  it('refuses an object the catalog does not know', async () => {
    const r = await call(
      'startScriptRun',
      {
        objectId: 'planet-x', tag: 'scientific', provider: 'anthropic',
        model: 'claude-opus-5', prompt: 'Write about it.',
      },
      admin.idToken,
    );
    expect(r.error?.status).toBe('FAILED_PRECONDITION');
  });

  it('runs the whole pipeline and leaves only reviewed-by-nobody drafts', async () => {
    const r = await call(
      'startScriptRun',
      {
        objectId: OBJECT, tag: 'scientific', provider: 'anthropic',
        model: 'claude-opus-5', prompt: 'House style: calm, second person.', variant: 'e2',
      },
      admin.idToken,
    );
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);

    const run = await waitForRun(r.result.runId);
    expect(run.status, run.error ?? '').toBe('done');
    expect(run.stages.map((s) => s.status)).toEqual(['done', 'done', 'done', 'done', 'done', 'done']);
    expect(run.stages.every((s) => (s.output ?? '').length > 0)).toBe(true);
    expect(run.totalOutputTokens).toBeGreaterThan(0);
    expect(run.resultScriptIds.sort()).toEqual([
      `${OBJECT}__sleep__any__e2`,
      `${OBJECT}__stargazing__any__e2`,
    ]);

    for (const scriptId of run.resultScriptIds) {
      const head = ScriptHead.parse(
        (await db.collection('scripts').doc(scriptId).get()).data(),
      );
      expect(head.enabled).toBe(false); // invisible until a human publishes
      expect(head.publishedVersionId).toBeNull();
      const version = ScriptVersion.parse(
        (await db.collection('scripts').doc(scriptId)
          .collection('versions').doc(head.draftVersionId!).get()).data(),
      );
      expect(version.authorKind).toBe('agent');
      expect(version.agentRunId).toBe(r.result.runId);
      expect(version.model).toBe('claude-opus-5');
    }

    const audit = await db
      .collection('auditLog')
      .where('action', '==', 'agentRun.start')
      .where('target', '==', r.result.runId)
      .get();
    expect(audit.size).toBe(1);
  });

  it('a second run on the same target adds draft versions, not scripts', async () => {
    const r = await call(
      'startScriptRun',
      {
        objectId: OBJECT, tag: 'scientific', provider: 'gemini',
        model: 'gemini-flash', prompt: 'Again, differently.', variant: 'e2',
      },
      admin.idToken,
    );
    const run = await waitForRun(r.result.runId);
    expect(run.status, run.error ?? '').toBe('done');

    const head = ScriptHead.parse(
      (await db.collection('scripts').doc(`${OBJECT}__sleep__any__e2`).get()).data(),
    );
    expect(head.latestVersion).toBe(2);
    expect(head.draftVersionId).toBe('v2');
    // The forward pointer on v1 — the once-write — holds for agent drafts too.
    const v1 = (await db.collection('scripts').doc(`${OBJECT}__sleep__any__e2`)
      .collection('versions').doc('v1').get()).data();
    expect(v1?.['nextVersionId']).toBe('v2');
  });
});

describe('startScriptRun with a one-run pipeline override (M16)', () => {
  it('executes the override chain and records it on the run', async () => {
    await db.recursiveDelete(db.collection('scripts').doc(`${OBJECT}__sleep__any__e3`));
    await db.recursiveDelete(db.collection('scripts').doc(`${OBJECT}__stargazing__any__e3`));

    const override = {
      overallPrompt: 'Two stages only, for the spec.',
      stages: [
        {
          id: 'drafter',
          title: 'Drafter',
          system: '{{overallPrompt}} You draft.',
          prompt: 'Draft a script about {{object}} in the {{type}} register.',
        },
        {
          id: 'checker',
          title: 'Checker',
          system: 'You check.',
          prompt: 'Check this: {{drafter}}',
          factCheck: true,
        },
      ],
      modeShifts: DEFAULT_PIPELINE.modeShifts,
    };
    const r = await call(
      'startScriptRun',
      {
        objectId: OBJECT, tag: 'historical', provider: 'anthropic',
        model: 'claude-opus-5', prompt: 'Two stages only, for the spec.',
        variant: 'e3', pipeline: override,
      },
      admin.idToken,
    );
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);

    const run = await waitForRun(r.result.runId);
    expect(run.status).toBe('done');
    expect(run.promptVersion).toBe('request-override');
    expect(run.stages.map((s) => s.name)).toEqual([
      'drafter', 'checker', 'tone-shift-sleep', 'tone-shift-stargazing',
    ]);
    // The recorded spec is the override, so the run is self-describing.
    expect(run.pipeline?.stages.map((s) => s.id)).toEqual(['drafter', 'checker']);
    // The fixture reply carries the CORRECTED SCRIPT/FLAGS sections; a
    // factCheck stage parses them rather than flowing the raw reply on.
    expect(run.stages.find((s) => s.name === 'checker')?.flags).toEqual([]);
    expect(run.resultScriptIds).toEqual([
      `${OBJECT}__sleep__any__e3`, `${OBJECT}__stargazing__any__e3`,
    ]);
  });
});
