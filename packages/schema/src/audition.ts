import { z } from 'zod';

import { VoiceClusterId, VoiceProvider } from './clusters.js';
import { ScriptId } from './common.js';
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
