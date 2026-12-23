import { z } from 'zod';

import { IsoTimestamp, Uid } from './common.js';

// Voice clusters (frontend/PLAN.md §6): the app names a register — fieldnote,
// deep-field, far-country, close — and the server owns what that resolves to.
// The console edits these; the render signature is computed from the RESOLVED
// values, never the cluster name, so a remap invalidates caches instead of
// serving the old voice off disk forever (PROGRESS §2).

/**
 * Which speech path renders a cluster. These name *paths*, not models — the model id is
 * resolved server-side, the way CLAUDE.md requires, because Google retires ids on its own
 * schedule and a stored one turns into a 404 nobody expected.
 *
 * - `gemini` — Gemini 3.8 Flash TTS (`gemini-3.8-flash-tts`) via Vertex AI (`generateContent`).
 *   Gemini 3.8 TTS models are only available through the Gemini platform / Vertex AI API (not
 *   Cloud TTS). Takes `promptText` in `parts[].speechMetadata.style`, selects voices via
 *   `speechConfig.voiceConfig.voice` (supporting the 30 prebuilt voices, Extended Voice Library
 *   IDs, and custom Voice Design / Remix / Replication IDs), and requests native MP3 via
 *   `generationConfig.responseFormat`.
 * - `chirp`  — Chirp 3 HD through Cloud TTS. The fallback; no expressive control at all.
 * - `vertex` — Legacy alias retained for existing audition history and batch experiments;
 *   routes to the same Gemini 3.8 Flash TTS Vertex AI path (`AUDIO_MP3`).
 */
export const VoiceProvider = z.enum(['gemini', 'chirp', 'vertex']);
export type VoiceProvider = z.infer<typeof VoiceProvider>;

export const VoiceClusterId = z.enum(['fieldnote', 'deep-field', 'far-country', 'close']);
export type VoiceClusterId = z.infer<typeof VoiceClusterId>;

/** voiceClusters/{clusterId} */
export const VoiceCluster = z.object({
  id: VoiceClusterId,
  label: z.string().min(1).max(100),
  description: z.string().max(500),
  provider: VoiceProvider,
  voiceName: z.string().min(1).max(128),
  /**
   * Gemini's only real control: the prose instruction. Free text HERE — behind
   * the admin lock — is fine; free text from the app never was (PROGRESS §2).
   */
  promptText: z.string().max(2000).optional(),
  /** Chirp's only control. Gemini ignores it — pace lives in the prompt. */
  speakingRate: z.number().min(0.25).max(2).optional(),
  updatedAt: IsoTimestamp,
  updatedBy: Uid,
});
export type VoiceCluster = z.infer<typeof VoiceCluster>;

/**
 * voiceClusters/{clusterId}/history/{entryId} — what the cluster used to be.
 * "What did far-country sound like last month" is a question that will be asked.
 */
export const VoiceClusterHistoryEntry = z.object({
  previous: VoiceCluster,
  replacedAt: IsoTimestamp,
  replacedBy: Uid,
});
export type VoiceClusterHistoryEntry = z.infer<typeof VoiceClusterHistoryEntry>;

export const UpsertVoiceClusterRequest = VoiceCluster.omit({
  updatedAt: true,
  updatedBy: true,
});
export type UpsertVoiceClusterRequest = z.infer<typeof UpsertVoiceClusterRequest>;
