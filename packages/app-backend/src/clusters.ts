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
import { createHash } from "node:crypto";

import { Firestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_STYLE,
  VoiceRequest,
  promptHash,
} from "./providers";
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
export interface ClusterDoc {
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
  return clusterVoiceRequest(snapshot.data() as ClusterDoc, clusterId, language);
}

/** Doc → request, shared by [resolveCluster] and listClusters (which already holds the doc). */
export function clusterVoiceRequest(
  data: ClusterDoc,
  clusterId: string,
  language: string
): VoiceRequest {
  const provider = data.provider;
  const voice = data.voiceName;
  if (provider === "vertex") {
    // Deliberate and worth its own message. The Vertex speech path (PLAN N16) exists for the
    // pre-render, which is a batch job that writes files; the live path here has to answer a
    // phone in a few seconds and returns MP3, which Vertex does not. A cluster pointed at it
    // is a console mistake, and "malformed" would send somebody looking for a typo.
    throw new HttpsError(
      "failed-precondition",
      `Cluster ${clusterId} is set to the Vertex path, which is for the pre-render, not for live synthesis.`
    );
  }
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

/**
 * A digest of what a cluster would render as, so the app can key its audio
 * cache off the RESOLVED mapping without synthesising anything. Built from the
 * same fields each provider puts in its render signature — an admin remap (new
 * voice, new prompt, new rate) or a server-side model bump changes the digest,
 * which is exactly the invalidation the design demands: the cluster name must
 * never be the cache key.
 */
export function clusterRenderKey(resolved: VoiceRequest): string {
  const signature: Record<string, string | number> =
    resolved.provider === "gemini"
      ? {
          provider: resolved.provider,
          voice: resolved.voice,
          language: resolved.language,
          model: DEFAULT_GEMINI_MODEL,
          ...(resolved.promptOverride
            ? { promptHash: promptHash(resolved.promptOverride) }
            : { style: DEFAULT_GEMINI_STYLE }),
        }
      : {
          provider: resolved.provider,
          voice: resolved.voice,
          language: resolved.language,
          speed: resolved.speed,
        };
  // Sorted key=value join, the same shape the app already derives from a
  // synthesize response's `rendered` block — the two stay comparable.
  const joined = Object.keys(signature)
    .sort()
    .map((key) => `${key}=${signature[key]}`)
    .join("|");
  return createHash("sha256").update(joined).digest("hex").slice(0, 16);
}
