/**
 * Voice clusters, resolved server-side (PROGRESS §2: the app names a REGISTER —
 * fieldnote, deep-field, far-country, close — and the server owns what that
 * sounds like; the admin console tunes the mapping).
 *
 * The app sends `voiceParams: { cluster: "far-country" }` and nothing else.
 * Resolution happens here, and the render signature is computed from the
 * RESOLVED values — provider, voice, prompt hash — never the cluster name, so a
 * remap in the console invalidates caches instead of serving the old voice off
 * disk forever. That consequence is load-bearing and tested.
 */
import { Firestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

import { VoiceRequest } from "./providers";
import { MAX_SPEED, MIN_SPEED, SPEED_DECIMALS, boundedNumber } from "./validate";

/** The four registers. Fixed vocabulary — an unknown name is a caller bug, not a lookup miss. */
export const CLUSTER_IDS = ["fieldnote", "deep-field", "far-country", "close"] as const;

/**
 * The cluster the request names, or null when it uses explicit voiceParams.
 * Pure, so it is unit-tested exhaustively; the Firestore read happens in
 * [resolveCluster].
 */
export function requestedCluster(voiceParams: unknown): string | null {
  if (!voiceParams || typeof voiceParams !== "object") return null;
  const params = voiceParams as Record<string, unknown>;
  if (params.cluster === undefined) return null;

  if (typeof params.cluster !== "string" || !CLUSTER_IDS.includes(params.cluster as never)) {
    throw new HttpsError(
      "invalid-argument",
      `voiceParams.cluster must be one of: ${CLUSTER_IDS.join(", ")}.`
    );
  }
  // A cluster IS the voice choice. Mixing it with explicit knobs would make the
  // request ambiguous about who owns the sound — refuse rather than guess.
  for (const key of ["provider", "voice", "style", "model", "speed"]) {
    if (params[key] !== undefined) {
      throw new HttpsError(
        "invalid-argument",
        `voiceParams.cluster cannot be combined with voiceParams.${key} — the server owns the mapping.`
      );
    }
  }
  return params.cluster;
}

/** What a cluster document must hold to be speakable. Written only by the admin console. */
interface ClusterDoc {
  provider?: string;
  voiceName?: string;
  promptText?: string;
  speakingRate?: number;
}

export async function resolveCluster(
  db: Firestore,
  clusterId: string,
  language: string
): Promise<VoiceRequest> {
  const snapshot = await db.collection("voiceClusters").doc(clusterId).get();
  if (!snapshot.exists) {
    // failed-precondition, not not-found: the name is valid, the project state
    // is not — tools/seed_clusters.mjs has not run against this environment.
    throw new HttpsError(
      "failed-precondition",
      `Cluster ${clusterId} is not configured — run tools/seed_clusters.mjs.`
    );
  }
  const data = snapshot.data() as ClusterDoc;
  const provider = data.provider;
  const voice = data.voiceName;
  if ((provider !== "gemini" && provider !== "chirp") || !voice) {
    throw new HttpsError("failed-precondition", `Cluster ${clusterId} is malformed.`);
  }

  // Same quantisation as the explicit path: the cluster doc is admin-written,
  // but an unbounded float would still be an unbounded cache key.
  const speed = Number(
    boundedNumber(data.speakingRate, 1.0, MIN_SPEED, MAX_SPEED, `${clusterId}.speakingRate`)
      .toFixed(SPEED_DECIMALS)
  );

  return {
    provider,
    voice,
    language,
    speed,
    ...(provider === "gemini" && data.promptText ? { promptOverride: data.promptText } : {}),
  };
}
