/**
 * Durable Cloud Storage cache for synthesized narration (Issue #7 / PLAN N4).
 *
 * Audio files live under `renders/{scriptId}/{textHash}_{voiceKey}.mp3` with the
 * actual rendered signature stored in object custom metadata. Both `app-backend`
 * (read-through + best-effort write-through on live synthesis) and
 * `admin-functions` (explicit pre-render via console / MCP) derive this exact
 * same path so pre-rendered clips are served directly without calling Cloud TTS.
 *
 * Every Storage call here is fail-open: a missing bucket, IAM boundary, or
 * transient GCS hiccup must never keep a listener from hearing a cue.
 */
import { createHash } from "node:crypto";

import { getStorage } from "firebase-admin/storage";

import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_STYLE,
  VoiceRequest,
  promptHash,
} from "./providers";

export function textHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/**
 * The canonical signature fields for a requested voice. Used both as the
 * cache-key input and as the fallback signature when a cached object lacks
 * custom metadata.
 */
export function requestedSignature(resolved: VoiceRequest): Record<string, string | number> {
  return resolved.provider === "gemini"
    ? {
        provider: resolved.provider,
        voice: resolved.voice,
        language: resolved.language,
        model: resolved.model ?? DEFAULT_GEMINI_MODEL,
        ...(resolved.promptOverride
          ? { promptHash: promptHash(resolved.promptOverride) }
          : { style: resolved.style ?? DEFAULT_GEMINI_STYLE }),
      }
    : {
        provider: resolved.provider,
        voice: resolved.voice,
        language: resolved.language,
        speed: resolved.speed,
      };
}

/**
 * 16-hex-char digest of the resolved voice parameters (never the cluster name).
 * Identical to `clusterRenderKey` so the phone cache key and Storage cache key
 * invalidate on the exact same changes.
 */
export function voiceCacheKey(resolved: VoiceRequest): string {
  const signature = requestedSignature(resolved);
  const joined = Object.keys(signature)
    .sort()
    .map((key) => `${key}=${signature[key]}`)
    .join("|");
  return createHash("sha256").update(joined).digest("hex").slice(0, 16);
}

export function renderStoragePath(
  scriptId: string,
  text: string,
  voice: VoiceRequest
): { textHash: string; voiceKey: string; path: string } {
  const tHash = textHash(text);
  const vKey = voiceCacheKey(voice);
  return {
    textHash: tHash,
    voiceKey: vKey,
    path: `renders/${scriptId}/${tHash}_${vKey}.mp3`,
  };
}

export interface CachedRender {
  audioBase64: string;
  signature?: Record<string, string | number>;
}

/** Best-effort Storage read. Returns null on miss or any Storage error. */
export async function readCachedRender(storagePath: string): Promise<CachedRender | null> {
  try {
    const file = getStorage().bucket().file(storagePath);
    const [exists] = await file.exists();
    if (!exists) return null;
    const [[bytes], [meta]] = await Promise.all([file.download(), file.getMetadata()]);
    let signature: Record<string, string | number> | undefined;
    const rawSig = meta?.metadata?.["signature"];
    if (typeof rawSig === "string") {
      try {
        signature = JSON.parse(rawSig) as Record<string, string | number>;
      } catch {
        signature = undefined;
      }
    }
    return { audioBase64: bytes.toString("base64"), signature };
  } catch {
    return null;
  }
}

/**
 * Best-effort Storage write-through. Never throws — if the live synthesis SA
 * does not have Storage write permission or Storage is unavailable, the
 * listener still receives their audio.
 */
export async function writeCachedRender(
  storagePath: string,
  audioBase64: string,
  info: {
    scriptId: string;
    revision: number;
    signature: Record<string, string | number>;
    source: string;
  }
): Promise<boolean> {
  try {
    const file = getStorage().bucket().file(storagePath);
    await file.save(Buffer.from(audioBase64, "base64"), {
      contentType: "audio/mpeg",
      resumable: false,
      metadata: {
        metadata: {
          scriptId: info.scriptId,
          revision: String(info.revision),
          signature: JSON.stringify(info.signature),
          renderedAt: new Date().toISOString(),
          source: info.source,
        },
      },
    });
    return true;
  } catch {
    return false;
  }
}
