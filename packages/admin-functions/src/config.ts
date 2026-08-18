/**
 * Console-edited limits (frontend/PLAN.md §8/M10): the audition cap the server
 * enforces and the thresholds the Spend panel warns at. A Firestore doc rather
 * than code because tuning a budget line should not be a deploy.
 */
import { getFirestore } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';

import {
  PipelineSpec,
  ScriptgenDefaults,
  UpdateConfigLimitsRequest,
  UpdatePipelineRequest,
  UpdatePipelineResponse,
  UpdateScriptgenDefaultsRequest,
} from '@nightsky/schema';

import { PIPELINE_CONFIG_DOC } from './pipeline.js';

import { writeAudit } from './audit.js';
import { parseRequest, requireAdmin, requireLiveGrant } from './guards.js';

export const updateConfigLimits = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(UpdateConfigLimitsRequest, request.data);
  await requireLiveGrant(actor);

  const ref = getFirestore().collection('config').doc('limits');
  const before = (await ref.get()).data();
  await ref.set({ ...payload, updatedAt: new Date().toISOString(), updatedBy: actor });

  await writeAudit({
    actorUid: actor,
    action: 'config.updateLimits',
    target: 'config/limits',
    before,
    after: { ...payload },
  });
  return { ok: true as const };
});

/**
 * The pipeline spec, console-edited (M16, decision 15). The version bump is
 * transactional — two saves cannot share a number — and every run stamps the
 * version it resolved, so "which wording produced this batch" stays answerable.
 */
export const updatePipeline = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(UpdatePipelineRequest, request.data);
  await requireLiveGrant(actor);

  const ref = getFirestore().collection('config').doc(PIPELINE_CONFIG_DOC);
  const now = new Date().toISOString();
  const { before, version } = await getFirestore().runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    const previous = snapshot.exists ? snapshot.data() : undefined;
    const nextVersion = ((previous?.['version'] as number | undefined) ?? 1) + 1;
    const spec: PipelineSpec = { ...payload, version: nextVersion };
    tx.set(ref, { ...PipelineSpec.parse(spec), updatedAt: now, updatedBy: actor });
    return { before: previous, version: nextVersion };
  });

  await writeAudit({
    actorUid: actor,
    action: 'pipeline.update',
    target: PIPELINE_CONFIG_DOC,
    // Whole specs are too big for an audit row; the config doc history is the
    // run docs themselves, each carrying its resolved spec.
    before: before && { version: before['version'], stageIds: (before['stages'] as { id: string }[])?.map((s) => s.id) },
    after: { version, stageIds: payload.stages.map((s) => s.id) },
  });
  const response: UpdatePipelineResponse = { ok: true, version };
  return response;
});

/** What "accept defaults" means for a batch (M17): provider, model, variant. */
export const updateScriptgenDefaults = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(UpdateScriptgenDefaultsRequest, request.data);
  await requireLiveGrant(actor);

  const ref = getFirestore().collection('config').doc('scriptgen');
  const before = (await ref.get()).data();
  const doc: ScriptgenDefaults = {
    ...payload,
    updatedAt: new Date().toISOString(),
    updatedBy: actor,
  };
  await ref.set(ScriptgenDefaults.parse(doc));

  await writeAudit({
    actorUid: actor,
    action: 'config.updateScriptgen',
    target: 'config/scriptgen',
    before: before && { provider: before['provider'], model: before['model'], variant: before['variant'] },
    after: { provider: payload.provider, model: payload.model, variant: payload.variant },
  });
  return { ok: true as const };
});
