/**
 * The scriptwriting harness against the emulator: startScriptRun queues a run,
 * the Firestore trigger executes every stage on fixture replies (no key, no
 * cent), and the output is exactly one agent-authored sleep DRAFT (N5) — a new
 * script is created disabled, and nothing is published.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import { AgentRun, ScriptHead, ScriptVersion } from '@nightsky/schema';

import {
  Account,
  call,
  createAccount,
  db,
  makeAdmin,
  seedCatalogObject,
} from './testing/emulator.js';

let admin: Account;

const OBJECT = 'polaris'; // seeded into catalogObjects below; this suite owns polaris, so no id collisions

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
  await db.recursiveDelete(db.collection('scripts').doc(`${OBJECT}__sleep__any__scientific`));
  // A fetched research source (the {{sources}} plumbing): the run should
  // record that it was grounded in this.
  await db.collection('research').doc(OBJECT).collection('sources').doc('wikipedia').set({
    objectId: OBJECT,
    sourceId: 'wikipedia',
    url: 'https://en.wikipedia.org/wiki/Polaris',
    title: 'Polaris',
    text: 'Polaris is the current northern pole star.',
    contentHash: '0123456789abcdef',
    textCharacters: 42,
    fetchedAt: new Date().toISOString(),
  });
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

  it('runs the whole pipeline and leaves only a reviewed-by-nobody draft', async () => {
    const r = await call(
      'startScriptRun',
      {
        objectId: OBJECT, tag: 'scientific', provider: 'anthropic',
        model: 'claude-opus-5', prompt: 'House style: calm, second person.',
      },
      admin.idToken,
    );
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);

    const run = await waitForRun(r.result.runId);
    expect(run.status, run.error ?? '').toBe('done');
    // The slimmed default chain (N5): researcher → writer → fact-checker,
    // no proofreader, no tone-shift stages.
    expect(run.stages.map((s) => s.name)).toEqual(['researcher', 'writer', 'fact-checker']);
    expect(run.stages.map((s) => s.status)).toEqual(['done', 'done', 'done']);
    expect(run.stages.every((s) => (s.output ?? '').length > 0)).toBe(true);
    expect(run.totalOutputTokens).toBeGreaterThan(0);
    // The run records which fetched sources grounded it (the {{sources}} plumbing).
    expect(run.researchSourceIds).toEqual(['wikipedia']);
    // The TYPE is the variant segment: each type gets its own script id.
    expect(run.resultScriptIds).toEqual([`${OBJECT}__sleep__any__scientific`]);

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
        model: 'gemini-flash', prompt: 'Again, differently.',
      },
      admin.idToken,
    );
    const run = await waitForRun(r.result.runId);
    expect(run.status, run.error ?? '').toBe('done');

    const head = ScriptHead.parse(
      (await db.collection('scripts').doc(`${OBJECT}__sleep__any__scientific`).get()).data(),
    );
    expect(head.latestVersion).toBe(2);
    expect(head.draftVersionId).toBe('v2');
    // The forward pointer on v1 — the once-write — holds for agent drafts too.
    const v1 = (await db.collection('scripts').doc(`${OBJECT}__sleep__any__scientific`)
      .collection('versions').doc('v1').get()).data();
    expect(v1?.['nextVersionId']).toBe('v2');
  });
});

describe('startScriptRun with a one-run pipeline override (M16)', () => {
  it('executes the override chain and records it on the run', async () => {
    await db.recursiveDelete(db.collection('scripts').doc(`${OBJECT}__sleep__any__historical`));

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
    };
    const r = await call(
      'startScriptRun',
      {
        objectId: OBJECT, tag: 'historical', provider: 'anthropic',
        model: 'claude-opus-5', prompt: 'Two stages only, for the spec.',
        pipeline: override,
      },
      admin.idToken,
    );
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);

    const run = await waitForRun(r.result.runId);
    expect(run.status).toBe('done');
    expect(run.promptVersion).toBe('request-override');
    expect(run.stages.map((s) => s.name)).toEqual(['drafter', 'checker']);
    // The recorded spec is the override, so the run is self-describing.
    expect(run.pipeline?.stages.map((s) => s.id)).toEqual(['drafter', 'checker']);
    // The fixture reply carries the CORRECTED SCRIPT/FLAGS sections; a
    // factCheck stage parses them rather than flowing the raw reply on.
    expect(run.stages.find((s) => s.name === 'checker')?.flags).toEqual([]);
    expect(run.resultScriptIds).toEqual([`${OBJECT}__sleep__any__historical`]);
  });
});

describe('experiment runs (the Lab, N9a/N10)', () => {
  it('refuses stage settings naming a stage the resolved pipeline does not have', async () => {
    const r = await call(
      'startScriptRun',
      {
        objectId: OBJECT, tag: 'dreamy', provider: 'anthropic',
        model: 'claude-opus-5', prompt: 'p', experiment: true,
        stageSettings: { 'not-a-stage': { temperature: 0.5 } },
      },
      admin.idToken,
    );
    expect(r.error?.status).toBe('INVALID_ARGUMENT');
  });

  it('runs with per-stage settings, writes no draft, and is adoptable', async () => {
    await db.recursiveDelete(db.collection('scripts').doc(`${OBJECT}__sleep__any__dreamy`));

    const r = await call(
      'startScriptRun',
      {
        objectId: OBJECT, tag: 'dreamy', provider: 'anthropic',
        model: 'claude-opus-5', prompt: 'Experiment prompt.', experiment: true,
        stageSettings: {
          // The cross-check shape: a different provider fact-checks the writing.
          'fact-checker': { provider: 'gemini', model: 'gemini-2.5-pro', reasoning: 'high' },
          writer: { temperature: 1.1 },
        },
      },
      admin.idToken,
    );
    expect(r.result?.ok, JSON.stringify(r.error)).toBe(true);

    const run = await waitForRun(r.result.runId);
    expect(run.status, run.error ?? '').toBe('done');
    expect(run.experiment).toBe(true);
    // The recorded spec carries the merged settings — the run is self-describing.
    const checker = run.pipeline?.stages.find((s) => s.id === 'fact-checker');
    expect(checker?.provider).toBe('gemini');
    expect(checker?.model).toBe('gemini-2.5-pro');
    expect(checker?.reasoning).toBe('high');
    expect(run.pipeline?.stages.find((s) => s.id === 'writer')?.temperature).toBe(1.1);
    // No draft: the output lives on the run alone.
    expect(run.resultScriptIds).toEqual([]);
    expect(run.finalText ?? '').not.toBe('');
    expect((await db.collection('scripts').doc(`${OBJECT}__sleep__any__dreamy`).get()).exists)
      .toBe(false);

    // Adoption turns the finalText into an ordinary agent draft.
    const adopted = await call(
      'adoptExperimentScript',
      { runId: r.result.runId },
      admin.idToken,
    );
    expect(adopted.result?.ok, JSON.stringify(adopted.error)).toBe(true);
    expect(adopted.result.scriptId).toBe(`${OBJECT}__sleep__any__dreamy`);

    const head = ScriptHead.parse(
      (await db.collection('scripts').doc(`${OBJECT}__sleep__any__dreamy`).get()).data(),
    );
    expect(head.enabled).toBe(false); // still nothing reaches a listener unreviewed
    const version = ScriptVersion.parse(
      (await db.collection('scripts').doc(`${OBJECT}__sleep__any__dreamy`)
        .collection('versions').doc(head.draftVersionId!).get()).data(),
    );
    expect(version.authorKind).toBe('agent');
    expect(version.agentRunId).toBe(r.result.runId);
    expect(version.text).toBe(run.finalText);
  });

  it('refuses to adopt a non-experiment run', async () => {
    const normal = await db
      .collection('agentRuns')
      .where('objectId', '==', OBJECT)
      .where('tag', '==', 'scientific')
      .limit(1)
      .get();
    const adopted = await call(
      'adoptExperimentScript',
      { runId: normal.docs[0].id },
      admin.idToken,
    );
    expect(adopted.error?.status).toBe('FAILED_PRECONDITION');
  });
});
