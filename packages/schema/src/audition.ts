import { z } from 'zod';

import { VoiceClusterId, VoiceProvider } from './clusters.js';
import { IsoTimestamp, ScriptId, Uid } from './common.js';
import { MAX_SCRIPT_TEXT } from './scripts.js';

// Audition (frontend/PLAN.md §8/M9) — the sharp endpoint. The only place in the
// system that will speak arbitrary text with arbitrary instructions; that is the
// point of it, and why it lives in the admin codebase behind the grant re-read
// and a per-admin daily character cap.

/** Explicit voice parameters, for experiments outside the four clusters. */
export const PreviewVoiceParams = z.object({
  provider: VoiceProvider,
  voice: z.string().min(1).max(128),
  /** Chirp only; gemini has no rate — pace lives in the prompt. */
  speed: z.number().min(0.25).max(2).optional(),
  promptText: z.string().max(2000).optional(),
});
export type PreviewVoiceParams = z.infer<typeof PreviewVoiceParams>;

export const PreviewSynthesisRequest = z
  .object({
    /** Exactly one of scriptId / rawText. */
    scriptId: ScriptId.optional(),
    rawText: z.string().min(1).max(MAX_SCRIPT_TEXT).optional(),
    /** Exactly one of clusterId / voiceParams. */
    clusterId: VoiceClusterId.optional(),
    voiceParams: PreviewVoiceParams.optional(),
    /** With clusterId: hear this prompt instead of the cluster's saved one. */
    stylePromptOverride: z.string().max(2000).optional(),
  })
  .refine((d) => (d.scriptId != null) !== (d.rawText != null), {
    message: 'exactly one of scriptId or rawText',
  })
  .refine((d) => (d.clusterId != null) !== (d.voiceParams != null), {
    message: 'exactly one of clusterId or voiceParams',
  });
export type PreviewSynthesisRequest = z.infer<typeof PreviewSynthesisRequest>;

export const PreviewSynthesisResponse = z.object({
  ok: z.literal(true),
  audioBase64: z.string(),
  /** What was actually rendered — resolved values, never the cluster name. */
  resolved: z.object({
    provider: VoiceProvider,
    voice: z.string(),
    promptText: z.string().nullable(),
    speed: z.number().nullable(),
    characters: z.number().int(),
  }),
  /** Where the mp3 was archived, or null if Storage was unavailable. */
  previewPath: z.string().nullable(),
  remainingDailyChars: z.number().int(),
});
export type PreviewSynthesisResponse = z.infer<typeof PreviewSynthesisResponse>;

/**
 * auditionHistory/{entryId} — one row per previewSynthesis call, written by
 * the callable so the Audition page can replay the last month of listening.
 * Carries the full text and every resolved setting (the Gemini style prompt
 * included) because "which prompt was that good take?" is exactly the
 * question this exists to answer. The mp3 itself lives at previewPath in
 * Storage, whose 30-day lifecycle rule bounds how far back replay reaches —
 * these rows describe an audition after its audio ages out.
 */
export const AuditionHistoryEntry = z.object({
  /** The words as rendered — script text at the time, or the raw text. */
  text: z.string().min(1).max(MAX_SCRIPT_TEXT),
  scriptId: ScriptId.nullable(),
  clusterId: VoiceClusterId.nullable(),
  /** Resolved values, same contract as the response: never just a cluster name. */
  provider: VoiceProvider,
  voice: z.string(),
  /** The Gemini style instruction actually sent, or null (chirp). */
  promptText: z.string().nullable(),
  speed: z.number().nullable(),
  characters: z.number().int(),
  /** Where the mp3 landed, or null if Storage was unavailable that day. */
  previewPath: z.string().nullable(),
  createdAt: IsoTimestamp,
  createdBy: Uid,
});
export type AuditionHistoryEntry = z.infer<typeof AuditionHistoryEntry>;
