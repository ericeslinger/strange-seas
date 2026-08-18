/**
 * The scriptwriting harness (frontend/PLAN.md §8/M11, pipeline-as-data M16).
 *
 * Runs are jobs, not requests: the model stages outlast any sensible client
 * timeout, so startScriptRun resolves the pipeline spec (request override →
 * config/scriptPipeline → default), stamps it on the run doc and returns; the
 * Firestore trigger below executes the recorded chain, then the two fixed
 * mode shifts, updating the doc as it goes. The console subscribes.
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
  CATALOG_BY_ID,
  DEFAULT_PIPELINE,
  MODE_SHIFT_STAGES,
  ScriptVersion,
  StartScriptRunRequest,
  StartScriptRunResponse,
} from '@nightsky/schema';

import { writeAudit } from './audit.js';
import { parseRequest, requireAdmin, requireLiveGrant } from './guards.js';
import { callLlm } from './llm.js';
import { parseFactCheck, renderTemplate, resolvePipeline } from './pipeline.js';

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

  const { spec, promptVersion } = await resolvePipeline(payload.pipeline);
  // The type's addendum as it stands NOW — recorded so a later retune of the
  // registry cannot rewrite what this run was steered by.
  const typeDoc = await getFirestore().collection('scriptTypes').doc(payload.tag).get();
  const typePrompt = (typeDoc.data()?.['promptAddendum'] as string | undefined) ?? '';

  const run: AgentRun = {
    objectId: payload.objectId,
    tag: payload.tag,
    provider: payload.provider,
    model: payload.model,
    prompt: payload.prompt,
    promptVersion,
    pipeline: spec,
    typePrompt,
    status: 'queued',
    stages: [...spec.stages.map((stage) => stage.id), ...MODE_SHIFT_STAGES].map((name) => ({
      name,
      status: 'pending' as const,
    })),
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
  provenance: { runId: string; model: string; promptVersion: string },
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
      promptVersion: provenance.promptVersion,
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
    // Pre-M16 queued docs carry no spec; the default is what they would have run.
    const spec = run.pipeline ?? DEFAULT_PIPELINE;

    // The template variables: built-ins plus every finished stage by id, plus
    // {{prev}} — whatever flowed out of the stage before (a fact-check stage
    // contributes its CORRECTED text, not its raw reply).
    const vars: Record<string, string> = {
      overallPrompt: run.prompt,
      object: catalogObject?.displayName ?? run.objectId,
      catalogRow: JSON.stringify(catalogObject),
      type: run.tag,
      typePrompt: run.typePrompt ?? '',
      prev: '',
    };

    const update = (fields: Record<string, unknown>) => ref.update({ ...fields });
    const runStage = async (
      name: string,
      templates: { system: string; prompt: string },
    ): Promise<string> => {
      const stage = stages.find((s) => s.name === name)!;
      stage.status = 'running';
      stage.startedAt = new Date().toISOString();
      await update({ status: 'running', stages });

      const reply = await callLlm(run.provider, {
        system: renderTemplate(templates.system, vars),
        prompt: renderTemplate(templates.prompt, vars),
        model: run.model,
      });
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
      for (const stageSpec of spec.stages) {
        const reply = await runStage(stageSpec.id, stageSpec);
        let flowed = reply;
        if (stageSpec.factCheck) {
          const { script: corrected, flags } = parseFactCheck(reply);
          stages.find((s) => s.name === stageSpec.id)!.flags = flags;
          await update({ stages });
          flowed = corrected;
        }
        vars[stageSpec.id] = flowed;
        vars['prev'] = flowed;
      }

      // Both shifts fork from the same chain output — runStage reads vars but
      // never writes them, so {{prev}} is the chain's final text for each.
      const sleep = await runStage('tone-shift-sleep', spec.modeShifts.sleep);
      const stargazing = await runStage('tone-shift-stargazing', spec.modeShifts.stargazing);

      const sleepId = `${run.objectId}__sleep__any__${variant}`;
      const stargazingId = `${run.objectId}__stargazing__any__${variant}`;
      const provenance = { runId, model: run.model, promptVersion: run.promptVersion };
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
