/**
 * Console-edited limits (frontend/PLAN.md §8/M10): the audition cap the server
 * enforces and the thresholds the Spend panel warns at. A Firestore doc rather
 * than code because tuning a budget line should not be a deploy.
 */
import { getFirestore } from 'firebase-admin/firestore';
import { onCall } from 'firebase-functions/v2/https';

import { UpdateConfigLimitsRequest } from '@nightsky/schema';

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
