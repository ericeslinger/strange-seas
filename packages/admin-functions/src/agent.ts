/**
 * The scriptwriting harness (frontend/PLAN.md §8/M11, pipeline-as-data M16).
 *
 * Runs are jobs, not requests: the model stages outlast any sensible client
 * timeout, so startScriptRun resolves the pipeline spec (request override →
 * config/scriptPipeline → default), stamps it on the run doc and returns; the
 * Firestore trigger below executes the recorded chain, updating the doc as it
 * goes, and the chain's final output is the sleep script (N5 — no mode fork;
 * stargazing is tabled until live directions exist). The console subscribes.
 *
 * The output is a DRAFT VERSION ONLY — created disabled if the script is new,
 * carrying authorKind 'agent' and the run id — reviewed in the editor's diff
 * and published by a human, or not at all.
 */
import { getFirestore } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import {
  AdoptExperimentScriptRequest,
  AdoptExperimentScriptResponse,
  AgentRun,
  AgentStage,
  DEFAULT_PIPELINE,
  PipelineSpec,
  ScriptTypeDoc,
  ScriptVersion,
  ScriptgenDefaults,
  MAX_CORPUS_BATCH_RUNS,
  StartCorpusBatchRequest,
  StartCorpusBatchResponse,
  StartScriptBatchRequest,
  StartScriptBatchResponse,
  StartScriptRunRequest,
  StartScriptRunResponse,
} from '@nightsky/schema';

import { writeAudit } from './audit.js';
import { parseRequest, requireAdmin, requireLiveGrant } from './guards.js';
import { callLlm } from './llm.js';
import {
  loadResearchSources,
  parseFactCheck,
  renderTemplate,
  resolvePipeline,
} from './pipeline.js';

// Anthropic only — Gemini authenticates as the runtime service account
// through Vertex (llm.ts / PLAN §3, decision 13).
const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');

/**
 * The catalogue row from `catalogObjects/` (N7 — the 688-object import, not
 * the engine's static 55). It is both the existence gate and the
 * fact-checker's ground truth, so a missing row refuses the run before any
 * tokens are spent.
 */
async function getCatalogObject(
  objectId: string,
): Promise<Record<string, unknown> | undefined> {
  const doc = await getFirestore().collection('catalogObjects').doc(objectId).get();
  return doc.exists ? (doc.data() as Record<string, unknown>) : undefined;
}

export const startScriptRun = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(StartScriptRunRequest, request.data);
  await requireLiveGrant(actor);

  // The fact-checker's ground truth must exist before any tokens are spent.
  if (!(await getCatalogObject(payload.objectId))) {
    throw new HttpsError(
      'failed-precondition',
      `${payload.objectId} is not in the catalog — a script for it could never play.`,
    );
  }

  const { spec: resolved, promptVersion } = await resolvePipeline(payload.pipeline);

  // Per-stage generation overrides (N9a/N10) are merged onto the resolved
  // spec's stages before the run doc is stamped, so the recorded pipeline is
  // exactly what each stage will run with. An unknown key is a refusal —
  // silently ignoring a typo'd stage id would run the wrong experiment.
  let spec = resolved;
  if (payload.stageSettings) {
    const known = new Set(resolved.stages.map((s) => s.id));
    for (const stageId of Object.keys(payload.stageSettings)) {
      if (!known.has(stageId)) {
        throw new HttpsError(
          'invalid-argument',
          `stageSettings names '${stageId}', which is not a stage of the resolved pipeline.`,
        );
      }
    }
    spec = {
      ...resolved,
      stages: resolved.stages.map((s) => ({ ...s, ...(payload.stageSettings?.[s.id] ?? {}) })),
    };
  }

  // The type's addendum as it stands NOW — recorded so a later retune of the
  // registry cannot rewrite what this run was steered by.
  const typeDoc = await getFirestore().collection('scriptTypes').doc(payload.tag).get();
  const typePrompt = (typeDoc.data()?.['promptAddendum'] as string | undefined) ?? '';

  const runId = await createRunDoc({
    objectId: payload.objectId,
    tag: payload.tag,
    provider: payload.provider,
    model: payload.model,
    prompt: payload.prompt,
    promptVersion,
    pipeline: spec,
    typePrompt,
    actor,
    experiment: payload.experiment,
  });

  await writeAudit({
    actorUid: actor,
    action: 'agentRun.start',
    target: runId,
    after: {
      objectId: payload.objectId,
      tag: payload.tag,
      provider: payload.provider,
      model: payload.model,
    },
  });
  const response: StartScriptRunResponse = { ok: true, runId };
  return response;
});

interface NewRun {
  objectId: string;
  tag: string;
  provider: 'anthropic' | 'gemini';
  model: string;
  prompt: string;
  promptVersion: string;
  pipeline: PipelineSpec;
  typePrompt: string;
  actor: string;
  batchId?: string;
  experiment?: boolean;
}

/** One queued run doc; creating it IS starting it (the trigger does the rest). */
async function createRunDoc(params: NewRun): Promise<string> {
  const run: AgentRun = {
    objectId: params.objectId,
    tag: params.tag,
    provider: params.provider,
    model: params.model,
    prompt: params.prompt,
    promptVersion: params.promptVersion,
    pipeline: params.pipeline,
    typePrompt: params.typePrompt,
    ...(params.batchId ? { batchId: params.batchId } : {}),
    ...(params.experiment ? { experiment: true } : {}),
    status: 'queued',
    stages: params.pipeline.stages.map((stage) => ({
      name: stage.id,
      status: 'pending' as const,
    })),
    resultScriptIds: [],
    totalInputTokens: 0,
    totalOutputTokens: 0,
    createdAt: new Date().toISOString(),
    createdBy: params.actor,
  };
  const ref = await getFirestore().collection('agentRuns').add(AgentRun.parse(run));
  return ref.id;
}

/**
 * The "M4 go" flow (frontend/PLAN.md §8/M17): one run per enabled type, all
 * defaults from config — the human supplies the object and presses go. Each
 * run is an ordinary agentRuns doc, so the worker, the live console view and
 * the review flow are untouched; batchId is only a grouping label.
 */
export const startScriptBatch = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(StartScriptBatchRequest, request.data);
  await requireLiveGrant(actor);

  if (!(await getCatalogObject(payload.objectId))) {
    throw new HttpsError(
      'failed-precondition',
      `${payload.objectId} is not in the catalog — a script for it could never play.`,
    );
  }

  const db = getFirestore();

  // Defaults: explicit request values win, config/scriptgen fills the rest.
  // No config and no explicit choice is a refusal, not a guess — decision 14
  // retired the last hardcoded model id and this callable does not get a new one.
  const defaultsSnapshot = await db.collection('config').doc('scriptgen').get();
  const defaults = defaultsSnapshot.exists
    ? ScriptgenDefaults.parse(defaultsSnapshot.data())
    : undefined;
  const provider = payload.provider ?? defaults?.provider;
  const model = payload.model ?? defaults?.model;
  if (!provider || !model) {
    throw new HttpsError(
      'failed-precondition',
      'No model defaults set — save them in the Pipeline panel or pass provider and model.',
    );
  }

  // The types: the named subset, or every enabled type in sort order.
  const typesSnapshot = await db.collection('scriptTypes').orderBy('sortOrder').get();
  const registry = typesSnapshot.docs.map((doc) => ScriptTypeDoc.parse(doc.data()));
  const types = payload.types
    ? payload.types.map((id) => {
        const found = registry.find((t) => t.id === id);
        if (!found) {
          throw new HttpsError('failed-precondition', `${id} is not in the type registry.`);
        }
        return found;
      })
    : registry.filter((t) => t.enabled);
  if (types.length === 0) {
    throw new HttpsError(
      'failed-precondition',
      'No enabled script types — seed or enable some in the Types panel.',
    );
  }

  // One spec for the whole batch, resolved once — a mid-batch config save
  // must not split the batch across pipeline versions.
  const { spec, promptVersion } = await resolvePipeline(undefined);

  const batchId = db.collection('agentRuns').doc().id;
  const runIds: string[] = [];
  for (const type of types) {
    runIds.push(
      await createRunDoc({
        objectId: payload.objectId,
        tag: type.id,
        provider,
        model,
        prompt: spec.overallPrompt,
        promptVersion,
        pipeline: spec,
        typePrompt: type.promptAddendum,
        actor,
        batchId,
      }),
    );
  }

  await writeAudit({
    actorUid: actor,
    action: 'agentRun.startBatch',
    target: batchId,
    after: {
      objectId: payload.objectId,
      types: types.map((t) => t.id),
      provider,
      model,
      runCount: runIds.length,
    },
  });
  const response: StartScriptBatchResponse = { ok: true, batchId, runIds };
  return response;
});

/**
 * The published narration for the rest of this object's constellation, as prompt material.
 *
 * Only *published* text, and deliberately: a draft is a sentence nobody has agreed to yet, and
 * differentiating against one would let an unreviewed phrasing steer the whole neighbourhood.
 *
 * Capped, because a big constellation can hold thirty objects and the point is a sense of what
 * has been said rather than the complete record. Taken in catalogue order so the same run twice
 * sees the same neighbours — a prompt that varies with Firestore's iteration order is a run that
 * cannot be reproduced.
 */
const NEIGHBOUR_LIMIT = 8;
const NEIGHBOUR_CHAR_CAP = 12_000;

async function loadConstellationScripts(
  objectId: string,
  catalogObject: Record<string, unknown>,
): Promise<string> {
  const constellation = catalogObject['constellation'];
  // Planets and the Moon carry none, which is the same fact that keeps them out of tours: they
  // do not stay in one. Nothing to differentiate against, and no special case needed to say so.
  if (typeof constellation !== 'string' || !constellation) return '';

  const db = getFirestore();
  const members = await db
    .collection('catalogObjects')
    .where('constellation', '==', constellation)
    .get();
  const ids = members.docs
    .map((doc) => doc.id)
    .filter((id) => id !== objectId)
    .sort();
  if (ids.length === 0) return '';

  const parts: string[] = [];
  let budget = NEIGHBOUR_CHAR_CAP;
  for (const id of ids) {
    if (parts.length >= NEIGHBOUR_LIMIT || budget <= 0) break;
    const scripts = await db.collection('scripts').where('objectId', '==', id).get();
    for (const doc of scripts.docs) {
      const data = doc.data();
      if (!data['publishedVersionId'] || data['enabled'] === false) continue;
      const text = String(data['text'] ?? '').slice(0, budget);
      if (!text.trim()) continue;
      parts.push(`--- ${id} (${data['tags']?.join(', ') ?? 'untyped'}) ---\n${text}`);
      budget -= text.length;
      break; // one per object: the openings are what converge, and one shows them
    }
  }
  return parts.join('\n\n');
}

/**
 * Write the corpus: many objects × many types, one press (PLAN N15).
 *
 * Deliberately the *immediate* path rather than a provider batch API. The measurement that
 * settled it (N15, 2026-08-22): a run costs about half a cent, so every script for all 695
 * objects at five types each is roughly twenty-five dollars, and batching halves a number
 * that was never large. What batching would cost instead is a GCS bucket, a JSONL writer, a
 * completion poller and a second failure surface — against a saving smaller than an evening.
 * Latency is no argument either: the batch tier targets twenty-four hours.
 *
 * The real constraint is concurrency, and this respects it by accident of design: the worker
 * is an `onDocumentCreated` trigger with maxInstances 4, so N run documents drain four at a
 * time whatever this creates. That is a throttle, not a queue to build.
 */
export const startCorpusBatch = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(StartCorpusBatchRequest, request.data);
  await requireLiveGrant(actor);

  const db = getFirestore();

  const defaultsSnapshot = await db.collection('config').doc('scriptgen').get();
  const defaults = defaultsSnapshot.exists
    ? ScriptgenDefaults.parse(defaultsSnapshot.data())
    : undefined;
  const provider = payload.provider ?? defaults?.provider;
  const model = payload.model ?? defaults?.model;
  if (!provider || !model) {
    throw new HttpsError(
      'failed-precondition',
      'No model defaults set — save them in the Pipeline panel or pass provider and model.',
    );
  }

  const typesSnapshot = await db.collection('scriptTypes').orderBy('sortOrder').get();
  const registry = typesSnapshot.docs.map((doc) => ScriptTypeDoc.parse(doc.data()));
  const types = payload.types
    ? payload.types.map((id) => {
        const found = registry.find((t) => t.id === id);
        if (!found) {
          throw new HttpsError('failed-precondition', `${id} is not in the type registry.`);
        }
        return found;
      })
    : registry.filter((t) => t.enabled);
  if (types.length === 0) {
    throw new HttpsError(
      'failed-precondition',
      'No enabled script types — seed or enable some in the Types panel.',
    );
  }

  // Every object is checked before anything is created. A run for an object that is not in
  // the catalogue would produce a script that can never play, and finding that out on run
  // 180 of 200 is finding it out too late.
  const unknown: string[] = [];
  for (const objectId of payload.objectIds) {
    if (!(await getCatalogObject(objectId))) unknown.push(objectId);
  }
  if (unknown.length) {
    throw new HttpsError(
      'failed-precondition',
      `Not in the catalog: ${unknown.slice(0, 10).join(', ')}${unknown.length > 10 ? `, and ${unknown.length - 10} more` : ''}.`,
    );
  }

  // What already exists, so a repeat press fills gaps instead of stacking versions. One read
  // of the collection rather than one per pair: at corpus scale that is the difference
  // between a query and a thousand.
  const skipExisting = payload.skipExisting ?? true;
  const written = new Set<string>();
  if (skipExisting) {
    const scripts = await db.collection('scripts').get();
    for (const doc of scripts.docs) {
      const data = doc.data();
      if (data['objectId'] && Array.isArray(data['tags'])) {
        for (const tag of data['tags']) written.add(`${data['objectId']}\u0000${tag}`);
      }
    }
  }

  const wanted: Array<{ objectId: string; type: ScriptTypeDoc }> = [];
  let skipped = 0;
  for (const objectId of payload.objectIds) {
    for (const type of types) {
      if (skipExisting && written.has(`${objectId}\u0000${type.id}`)) {
        skipped += 1;
        continue;
      }
      wanted.push({ objectId, type });
    }
  }

  if (wanted.length === 0) {
    throw new HttpsError(
      'failed-precondition',
      `Every one of those ${skipped} scripts already exists. Untick "skip what exists" to rewrite them.`,
    );
  }
  if (wanted.length > MAX_CORPUS_BATCH_RUNS) {
    throw new HttpsError(
      'invalid-argument',
      `That is ${wanted.length} runs; the limit is ${MAX_CORPUS_BATCH_RUNS} per press. ` +
        'Narrow the filter or pick fewer types.',
    );
  }

  // One spec for the whole build, resolved once: a pipeline save halfway through must not
  // split a corpus across two prompt versions, which is the same reason startScriptBatch
  // resolves once.
  const { spec, promptVersion } = await resolvePipeline(undefined);
  const batchId = db.collection('agentRuns').doc().id;
  const runIds: string[] = [];
  for (const { objectId, type } of wanted) {
    runIds.push(
      await createRunDoc({
        objectId,
        tag: type.id,
        provider,
        model,
        prompt: spec.overallPrompt,
        promptVersion,
        pipeline: spec,
        typePrompt: type.promptAddendum,
        actor,
        batchId,
      }),
    );
  }

  await writeAudit({
    actorUid: actor,
    action: 'agentRun.startCorpusBatch',
    target: batchId,
    after: {
      objects: payload.objectIds.length,
      types: types.map((t) => t.id),
      provider,
      model,
      runCount: runIds.length,
      skipped,
    },
  });
  const response: StartCorpusBatchResponse = { ok: true, batchId, runIds, skipped };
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
 * The Lab's adoption path: turn a finished experiment run's finalText into an
 * agent draft on the real script — same id convention, same provenance shape
 * as a normal run's draft, so the review-then-publish flow is unchanged. The
 * text comes from the run doc, never the request: the client names a run it
 * liked, it does not get to supply words under an agent's byline.
 */
export const adoptExperimentScript = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(AdoptExperimentScriptRequest, request.data);
  await requireLiveGrant(actor);

  const snapshot = await getFirestore().collection('agentRuns').doc(payload.runId).get();
  if (!snapshot.exists) {
    throw new HttpsError('not-found', `No run called ${payload.runId}.`);
  }
  const run = AgentRun.parse(snapshot.data());
  if (!run.experiment) {
    throw new HttpsError(
      'failed-precondition',
      'That run already wrote its draft — only experiment runs are adopted.',
    );
  }
  if (run.status !== 'done' || !run.finalText) {
    throw new HttpsError('failed-precondition', 'The run has no finished script to adopt.');
  }

  const scriptId = `${run.objectId}__sleep__any__${run.tag}`;
  await writeAgentDraft(
    scriptId,
    { objectId: run.objectId, mode: 'sleep', tag: run.tag, variant: run.tag },
    run.finalText,
    { runId: payload.runId, model: run.model, promptVersion: run.promptVersion },
  );
  await snapshot.ref.update({ resultScriptIds: [scriptId] });

  await writeAudit({
    actorUid: actor,
    action: 'agentRun.adoptExperiment',
    target: payload.runId,
    after: { scriptId },
  });
  const response: AdoptExperimentScriptResponse = { ok: true, scriptId };
  return response;
});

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
    if (run.status !== 'queued') return; // replayed event; the doc has moved on

    const stages: AgentStage[] = run.stages.map((s) => ({ ...s }));
    let totalIn = 0;
    let totalOut = 0;

    const catalogObject = await getCatalogObject(run.objectId);
    // The callable gated on existence, but the importer can remove a row
    // between queueing and pickup. Fail the run visibly and return — a throw
    // here would escape to Eventarc and just be redelivered.
    if (!catalogObject) {
      await snapshot.ref.update({
        status: 'error',
        error: `${run.objectId} is not in catalogObjects — removed after queueing?`,
        finishedAt: new Date().toISOString(),
      });
      return;
    }
    // Pre-M16 queued docs carry no spec; the default is what they would have run.
    const spec = run.pipeline ?? DEFAULT_PIPELINE;

    // The fetched ground truth (research/{objectId}/sources). Recorded on the
    // run before any stage spends a token, so provenance says what the model
    // was shown even if the run then dies.
    const research = await loadResearchSources(run.objectId);
    await ref.update({ researchSourceIds: research.ids });

    // What the rest of this constellation already says (PLAN N11). The scope is the
    // constellation rather than an angular radius because the constellation is the narration
    // *chunk* — N13's tours read three to five of its members back to back, so that group is
    // the only place a repeated opening is actually audible. Two objects eight degrees apart
    // in different constellations are never heard in the same hour.
    const neighbours = await loadConstellationScripts(run.objectId, catalogObject);

    // The template variables: built-ins plus every finished stage by id, plus
    // {{prev}} — whatever flowed out of the stage before (a fact-check stage
    // contributes its CORRECTED text, not its raw reply).
    const vars: Record<string, string> = {
      overallPrompt: run.prompt,
      object: String(catalogObject['displayName'] ?? run.objectId),
      catalogRow: JSON.stringify(catalogObject),
      type: run.tag,
      typePrompt: run.typePrompt ?? '',
      sources: research.text,
      neighbours,
      prev: '',
    };

    const update = (fields: Record<string, unknown>) => ref.update({ ...fields });
    const runStage = async (
      name: string,
      templates: {
        system: string;
        prompt: string;
        provider?: 'anthropic' | 'gemini';
        model?: string;
        temperature?: number;
        reasoning?: 'none' | 'low' | 'medium' | 'high';
      },
    ): Promise<string> => {
      const stage = stages.find((s) => s.name === name)!;
      stage.status = 'running';
      stage.startedAt = new Date().toISOString();
      await update({ status: 'running', stages });

      // A stage's own settings outrank the run's (N9a: this is how Anthropic
      // gets to check Gemini's writing inside one run, and vice versa).
      const reply = await callLlm(templates.provider ?? run.provider, {
        system: renderTemplate(templates.system, vars),
        prompt: renderTemplate(templates.prompt, vars),
        model: templates.model ?? run.model,
        ...(templates.temperature != null ? { temperature: templates.temperature } : {}),
        ...(templates.reasoning ? { reasoning: templates.reasoning } : {}),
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

      // The chain's final output IS the sleep script (N5): the eyes-closed
      // framing lives in the prompts, there is no tone-shift stage, and
      // stargazing is tabled until live directions exist (N6). A saved spec's
      // leftover modeShifts, if any, is deliberately ignored.
      //
      // The TYPE is the variant segment: each type is its own script, so a
      // typed batch fans into N scripts rather than stacking N versions of
      // one, and re-running the same type stacks versions on that type's id
      // — which is what the review diff wants. (Before this, all five typed
      // runs of a batch landed on `${objectId}__sleep__any__a1` and only the
      // last one was visible as the draft.)
      // An experiment run (the Lab) stops here: its script lives on the run
      // doc as finalText, is compared against its siblings in the Lab's
      // viewer, and becomes a draft only through adoptExperimentScript.
      if (run.experiment) {
        await update({
          status: 'done',
          finalText: vars['prev'],
          finishedAt: new Date().toISOString(),
        });
        return;
      }

      const sleepId = `${run.objectId}__sleep__any__${run.tag}`;
      const provenance = { runId, model: run.model, promptVersion: run.promptVersion };
      await writeAgentDraft(
        sleepId,
        { objectId: run.objectId, mode: 'sleep', tag: run.tag, variant: run.tag },
        vars['prev'],
        provenance,
      );

      await update({
        status: 'done',
        finalText: vars['prev'],
        resultScriptIds: [sleepId],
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
