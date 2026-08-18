/**
 * The script-type registry (frontend/PLAN.md §8/M15, decision 15): the
 * spanning set of types is Eric's to grow from the console, so it lives in
 * scriptTypes/{typeId} rather than in an enum. No history subcollection — a
 * type edit is prompt tuning, and the audit log plus each run's recorded
 * prompt already reconstruct what any given draft was steered by.
 */
import { getFirestore } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';

import { ScriptTypeDoc, UpsertScriptTypeRequest } from '@nightsky/schema';

import { writeAudit } from './audit.js';
import { parseRequest, requireAdmin, requireLiveGrant } from './guards.js';

export const upsertScriptType = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(UpsertScriptTypeRequest, request.data);
  await requireLiveGrant(actor);

  const db = getFirestore();
  const now = new Date().toISOString();
  const ref = db.collection('scriptTypes').doc(payload.id);
  const doc: ScriptTypeDoc = { ...payload, updatedAt: now, updatedBy: actor };

  const before = (await ref.get()).data();
  await ref.set(ScriptTypeDoc.parse(doc));

  await writeAudit({
    actorUid: actor,
    action: 'scriptType.upsert',
    target: payload.id,
    before: before && {
      label: before['label'],
      promptAddendum: before['promptAddendum'],
      enabled: before['enabled'],
    },
    after: {
      label: doc.label,
      promptAddendum: doc.promptAddendum,
      enabled: doc.enabled,
    },
  });
  return { ok: true as const };
});
