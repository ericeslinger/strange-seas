import { z } from 'zod';

import { VoiceClusterId, VoiceProvider } from './clusters.js';
import { IsoTimestamp, Language, ScriptId, Uid } from './common.js';

// Durable TTS render store and pre-render jobs (Issue #7 / N4).
//
// Audio files live in Cloud Storage under `renders/{scriptId}/{textHash}_{voiceKey}.{ext}`.
// `ttsRenders/{renderId}` indexes them in Firestore so the console and MCP tools can check
// cache coverage without listing GCS objects. `renderJobs/{jobId}` drives asynchronous batch
// pre-renders via a Firestore trigger, matching the agentRuns pattern.

export const RenderSource = z.enum(['admin', 'mcp', 'batch']);
export type RenderSource = z.infer<typeof RenderSource>;

/** ttsRenders/{renderId} where renderId = `${scriptId}__${textHash}__${voiceKey}` */
export const TtsRenderDoc = z.object({
  id: z.string().min(1).max(300),
  scriptId: ScriptId,
  revision: z.number().int().min(1),
  clusterId: VoiceClusterId.nullable(),
  language: Language,
  provider: VoiceProvider,
  voice: z.string().min(1).max(128),
  model: z.string().min(1).max(128).optional(),
  textHash: z.string().regex(/^[0-9a-f]{16}$/),
  voiceKey: z.string().regex(/^[0-9a-f]{16}$/),
  storagePath: z.string().min(1).max(400),
  contentType: z.enum(['audio/mpeg', 'audio/wav']),
  bytes: z.number().int().min(0),
  characters: z.number().int().min(0),
  renderedAt: IsoTimestamp,
  renderedBy: Uid,
  source: RenderSource,
});
export type TtsRenderDoc = z.infer<typeof TtsRenderDoc>;

export const RenderItemStatus = z.enum(['cached', 'skipped', 'failed']);
export type RenderItemStatus = z.infer<typeof RenderItemStatus>;

export const RenderItemResult = z.object({
  scriptId: ScriptId,
  clusterId: VoiceClusterId,
  status: RenderItemStatus,
  storagePath: z.string().optional(),
  bytes: z.number().int().min(0).optional(),
  error: z.string().max(1000).optional(),
});
export type RenderItemResult = z.infer<typeof RenderItemResult>;

export const RenderJobStatus = z.enum(['queued', 'running', 'done', 'failed']);
export type RenderJobStatus = z.infer<typeof RenderJobStatus>;

/** renderJobs/{jobId} — async batch pre-render tracker. */
export const RenderJobDoc = z.object({
  status: RenderJobStatus,
  scriptIds: z.array(ScriptId).min(1).max(500),
  clusterIds: z.array(VoiceClusterId).min(1).max(4),
  language: Language,
  force: z.boolean(),
  total: z.number().int().min(0),
  completed: z.number().int().min(0),
  cached: z.number().int().min(0),
  skipped: z.number().int().min(0),
  failed: z.number().int().min(0),
  results: z.array(RenderItemResult),
  createdAt: IsoTimestamp,
  startedAt: IsoTimestamp.optional(),
  finishedAt: IsoTimestamp.optional(),
  createdBy: Uid,
  source: z.enum(['admin', 'mcp']),
  error: z.string().max(2000).optional(),
});
export type RenderJobDoc = z.infer<typeof RenderJobDoc>;

/** Synchronously synthesize & cache one script across one or more voice clusters. */
export const CacheScriptAudioRequest = z.object({
  scriptId: ScriptId,
  /** Omit to render across all live (non-vertex) configured voice clusters. */
  clusterIds: z.array(VoiceClusterId).min(1).max(4).optional(),
  language: Language.default('en-US'),
  /** Re-synthesize and overwrite even when an up-to-date cached file already exists. */
  force: z.boolean().default(false),
});
export type CacheScriptAudioRequest = z.input<typeof CacheScriptAudioRequest>;
export type CacheScriptAudioInput = z.output<typeof CacheScriptAudioRequest>;

export const CacheScriptAudioResponse = z.object({
  ok: z.literal(true),
  scriptId: ScriptId,
  revision: z.number().int().min(1),
  results: z.array(RenderItemResult),
  remainingDailyChars: z.number().int().min(0),
});
export type CacheScriptAudioResponse = z.infer<typeof CacheScriptAudioResponse>;

/** Queue an async batch pre-render job across scripts and voice clusters. */
export const StartRenderJobRequest = z.object({
  /** Explicit scripts to cache; omit to select enabled published scripts up to `limit`. */
  scriptIds: z.array(ScriptId).min(1).max(500).optional(),
  /** Omit to render across all live (non-vertex) configured voice clusters. */
  clusterIds: z.array(VoiceClusterId).min(1).max(4).optional(),
  language: Language.default('en-US'),
  force: z.boolean().default(false),
  /** Cap when selecting scripts automatically (ignored when scriptIds is supplied). */
  limit: z.number().int().min(1).max(500).default(100),
});
export type StartRenderJobRequest = z.input<typeof StartRenderJobRequest>;
export type StartRenderJobInput = z.output<typeof StartRenderJobRequest>;

export const StartRenderJobResponse = z.object({
  ok: z.literal(true),
  jobId: z.string().min(1),
  total: z.number().int().min(0),
  scriptCount: z.number().int().min(0),
  clusterIds: z.array(VoiceClusterId),
});
export type StartRenderJobResponse = z.infer<typeof StartRenderJobResponse>;
