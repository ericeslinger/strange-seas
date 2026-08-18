/**
 * The scriptwriting harness (frontend/PLAN.md §8/M11).
 *
 * Runs are jobs, not requests: six model stages outlast any sensible client
 * timeout, so startScriptRun creates the run doc and returns, and the Firestore
 * trigger below executes researcher → writer → fact-checker → proofreader →
 * tone-shifter ×2, updating the doc as it goes. The console subscribes.
 *
 * The output is DRAFT VERSIONS ONLY — created disabled if the script is new,
 * carrying authorKind 'agent' and the run id — reviewed in the editor's diff
 * and published by a human, or not at all.
 */
import { getFirestore } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import {
  AgentRun,
  AgentStage,
  AgentStageName,
  CATALOG_BY_ID,
  ScriptVersion,
  StartScriptRunRequest,
  StartScriptRunResponse,
} from '@nightsky/schema';

import { writeAudit } from './audit.js';
import { parseRequest, requireAdmin, requireLiveGrant } from './guards.js';
import { callLlm } from './llm.js';
import { PROMPT_VERSION, STAGE_PROMPTS, StageContext, parseFactCheck } from './prompts.js';

// Anthropic only — Gemini authenticates as the runtime service account
// through Vertex (llm.ts / PLAN §3, decision 13).
const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');

export const startScriptRun = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(StartScriptRunRequest, request.data);
  await requireLiveGrant(actor);

  // The fact-checker's ground truth must exist before any tokens are spent.
  if (!CATALOG_BY_ID.has(payload.objectId)) {
    throw new HttpsError(
      'failed-precondition',
      `${payload.objectId} is not in the catalog — a script for it could never play.`,
    );
  }

  const run: AgentRun = {
    objectId: payload.objectId,
    tag: payload.tag,
    provider: payload.provider,
    model: payload.model,
    prompt: payload.prompt,
    promptVersion: PROMPT_VERSION,
    status: 'queued',
    stages: (
      ['researcher', 'writer', 'fact-checker', 'proofreader',
        'tone-shift-sleep', 'tone-shift-stargazing'] as AgentStageName[]
    ).map((name) => ({ name, status: 'pending' as const })),
    resultScriptIds: [],
    totalInputTokens: 0,
    totalOutputTokens: 0,
    createdAt: new Date().toISOString(),
    createdBy: actor,
  };
  // The variant rides alongside the schema'd fields: it names which script ids
  // the worker will write, so it is part of the run's identity.
  const ref = await getFirestore()
    .collection('agentRuns')
    .add({ ...AgentRun.parse(run), variant: payload.variant });

  await writeAudit({
    actorUid: actor,
    action: 'agentRun.start',
    target: ref.id,
    after: {
      objectId: payload.objectId,
      tag: payload.tag,
      provider: payload.provider,
      model: payload.model,
    },
  });
  const response: StartScriptRunResponse = { ok: true, runId: ref.id };
  return response;
});

/**
 * A draft version written by the pipeline: same transaction shape as
 * createScript/saveDraft, agent provenance instead of a human author, and a
 * brand-new script starts disabled so no phone ever sees it pre-review.
 */
async function writeAgentDraft(
  scriptId: string,
  meta: { objectId: string; mode: 'sleep' | 'stargazing'; tag: string; variant: string },
  text: string,
  provenance: { runId: string; model: string },
): Promise<void> {
  const db = getFirestore();
  const head = db.collection('scripts').doc(scriptId);
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(head);
    const versionOf = (n: number) => `v${n}`;
    const base: Omit<ScriptVersion, 'version' | 'prevVersionId'> = {
      text,
      nextVersionId: null,
      authorKind: 'agent',
      agentRunId: provenance.runId,
      model: provenance.model,
      promptVersion: PROMPT_VERSION,
      createdAt: now,
      createdBy: `agentRun:${provenance.runId}`,
    };

    if (!snapshot.exists) {
      tx.set(head, {
        id: scriptId,
        objectId: meta.objectId,
        mode: meta.mode,
        kind: 'any',
        variant: meta.variant,
        tags: [meta.tag],
        lang: 'en-US',
        title: `${meta.objectId} — ${meta.tag} (${meta.mode}, agent draft)`,
        enabled: false,
        revision: 1,
        text,
        publishedVersionId: null,
        draftVersionId: versionOf(1),
        latestVersion: 1,
        createdAt: now,
        createdBy: base.createdBy,
        updatedAt: now,
        updatedBy: base.createdBy,
      });
      tx.set(
        head.collection('versions').doc(versionOf(1)),
        ScriptVersion.parse({ ...base, version: 1, prevVersionId: null }),
      );
      return;
    }

    const latest = snapshot.data()?.['latestVersion'];
    if (typeof latest !== 'number') {
      throw new Error(`${scriptId} predates the versioned model — migrate first.`);
    }
    const n = latest + 1;
    tx.set(
      head.collection('versions').doc(versionOf(n)),
      ScriptVersion.parse({
        ...base,
        version: n,
        prevVersionId: latest > 0 ? versionOf(latest) : null,
      }),
    );
    if (latest > 0) {
      tx.update(head.collection('versions').doc(versionOf(latest)), {
        nextVersionId: versionOf(n),
      });
    }
    tx.update(head, {
      draftVersionId: versionOf(n),
      latestVersion: n,
      updatedAt: now,
      updatedBy: base.createdBy,
    });
  });
}

/**
 * The worker. One Firestore write starts it; everything it learns goes back on
 * the run doc, so a good script can be traced to what produced it and a bad
 * batch found by its run.
 */
export const agentRunWorker = onDocumentCreated(
  {
    document: 'agentRuns/{runId}',
    timeoutSeconds: 540,
    secrets: [ANTHROPIC_API_KEY],
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;
    const runId = event.params.runId;
    const ref = snapshot.ref;
    const run = AgentRun.parse(snapshot.data());
    const variant = (snapshot.data()['variant'] as string | undefined) ?? 'a1';
    if (run.status !== 'queued') return; // replayed event; the doc has moved on

    const stages: AgentStage[] = run.stages.map((s) => ({ ...s }));
    let totalIn = 0;
    let totalOut = 0;

    const catalogObject = CATALOG_BY_ID.get(run.objectId);
    const ctx: StageContext = {
      overallPrompt: run.prompt,
      catalogRow: JSON.stringify(catalogObject),
      objectDisplayName: catalogObject?.displayName ?? run.objectId,
      tag: run.tag,
    };

    const update = (fields: Record<string, unknown>) => ref.update({ ...fields });
    const runStage = async (
      name: AgentStageName,
      make: () => { system: string; prompt: string },
    ): Promise<string> => {
      const stage = stages.find((s) => s.name === name)!;
      stage.status = 'running';
      stage.startedAt = new Date().toISOString();
      await update({ status: 'running', stages });

      const reply = await callLlm(run.provider, { ...make(), model: run.model });
      stage.status = 'done';
      stage.output = reply.text;
      stage.inputTokens = reply.inputTokens;
      stage.outputTokens = reply.outputTokens;
      stage.finishedAt = new Date().toISOString();
      totalIn += reply.inputTokens;
      totalOut += reply.outputTokens;
      await update({ stages, totalInputTokens: totalIn, totalOutputTokens: totalOut });
      return reply.text;
    };

    try {
      const research = await runStage('researcher', () => STAGE_PROMPTS.researcher(ctx));
      const draft = await runStage('writer', () => STAGE_PROMPTS.writer(ctx, research));

      const checked = await runStage('fact-checker', () =>
        STAGE_PROMPTS.factChecker(ctx, draft, research),
      );
      const { script: corrected, flags } = parseFactCheck(checked);
      stages.find((s) => s.name === 'fact-checker')!.flags = flags;
      await update({ stages });

      const polished = await runStage('proofreader', () =>
        STAGE_PROMPTS.proofreader(ctx, corrected),
      );
      const sleep = await runStage('tone-shift-sleep', () =>
        STAGE_PROMPTS.toneShiftSleep(ctx, polished),
      );
      const stargazing = await runStage('tone-shift-stargazing', () =>
        STAGE_PROMPTS.toneShiftStargazing(ctx, polished),
      );

      const sleepId = `${run.objectId}__sleep__any__${variant}`;
      const stargazingId = `${run.objectId}__stargazing__any__${variant}`;
      const provenance = { runId, model: run.model };
      await writeAgentDraft(
        sleepId,
        { objectId: run.objectId, mode: 'sleep', tag: run.tag, variant },
        sleep,
        provenance,
      );
      await writeAgentDraft(
        stargazingId,
        { objectId: run.objectId, mode: 'stargazing', tag: run.tag, variant },
        stargazing,
        provenance,
      );

      await update({
        status: 'done',
        resultScriptIds: [sleepId, stargazingId],
        finishedAt: new Date().toISOString(),
      });
    } catch (err) {
      const failed = stages.find((s) => s.status === 'running');
      if (failed) {
        failed.status = 'error';
        failed.error = err instanceof Error ? err.message : String(err);
      }
      await update({
        status: 'error',
        stages,
        error: err instanceof Error ? err.message : String(err),
        finishedAt: new Date().toISOString(),
      });
    }
  },
);
