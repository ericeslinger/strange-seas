/**
 * Voice cluster mutations (frontend/PLAN.md §8/M8). The write keeps the old
 * value in a history subcollection — a remapped register is a listening
 * decision worth being able to reconstruct.
 */
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { UpsertVoiceClusterRequest, VoiceCluster, VoiceClusterHistoryEntry } from '@nightsky/schema';

import { writeAudit } from './audit.js';
import { parseRequest, requireAdmin, requireLiveGrant } from './guards.js';

export const upsertVoiceCluster = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(UpsertVoiceClusterRequest, request.data);
  await requireLiveGrant(actor);

  if (payload.provider === 'gemini' && !payload.promptText?.trim()) {
    // The prompt is Gemini's only control (PROGRESS §2) — a promptless gemini
    // cluster is a mistake, not a minimalist choice.
    throw new HttpsError('invalid-argument', 'A gemini cluster needs promptText.');
  }

  const db = getFirestore();
  const now = new Date().toISOString();
  const ref = db.collection('voiceClusters').doc(payload.id);
  const cluster: VoiceCluster = { ...payload, updatedAt: now, updatedBy: actor };

  const before = await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref);
    const previous = snapshot.exists ? snapshot.data() : undefined;
    if (previous) {
      const entry: VoiceClusterHistoryEntry = {
        previous: VoiceCluster.parse(previous),
        replacedAt: now,
        replacedBy: actor,
      };
      // History keyed by timestamp: lexicographic order IS chronological order.
      tx.set(ref.collection('history').doc(now), entry);
    }
    tx.set(ref, VoiceCluster.parse(cluster));
    return previous;
  });

  await writeAudit({
    actorUid: actor,
    action: 'cluster.update',
    target: payload.id,
    before: before && {
      provider: before['provider'],
      voiceName: before['voiceName'],
      promptText: before['promptText'] ?? null,
      speakingRate: before['speakingRate'] ?? null,
    },
    after: {
      provider: cluster.provider,
      voiceName: cluster.voiceName,
      promptText: cluster.promptText ?? null,
      speakingRate: cluster.speakingRate ?? null,
    },
  });
  return { ok: true as const };
});
