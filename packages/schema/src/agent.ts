import { z } from 'zod';

import { IsoTimestamp, Uid } from './common.js';
import { PipelineSpec, StageId, UpdatePipelineRequest } from './pipeline.js';
import { ScriptTag } from './scripts.js';

// The scriptwriting harness (frontend/PLAN.md §8/M11). Runs are jobs, not
// requests: startScriptRun creates agentRuns/{runId} and returns; a Firestore
// trigger executes the stages and updates the doc; the console subscribes.
// Nothing an agent writes reaches a listener without a human pressing publish —
// the pipeline produces DRAFT VERSIONS only, carrying full provenance.

export const LlmProvider = z.enum(['anthropic', 'gemini']);
export type LlmProvider = z.infer<typeof LlmProvider>;

/**
 * Stage names come from the pipeline spec (M16), so this is a slug, not an
 * enum — the run doc's stages mirror whatever spec the run resolved. (Pre-N5
 * run docs also carry the retired tone-shift-* stage names; the slug admits
 * them.)
 */
export const AgentStageName = z.string().regex(/^[a-z][a-z0-9-]{1,40}$/);
export type AgentStageName = z.infer<typeof AgentStageName>;

export const AgentStage = z.object({
  name: AgentStageName,
  status: z.enum(['pending', 'running', 'done', 'error']),
  /** The stage's full output — the run doc is the audit trail for a bad batch. */
  output: z.string().optional(),
  /** Fact-checker only: claims it could not verify against the catalog. */
  flags: z.array(z.string()).optional(),
  inputTokens: z.number().int().optional(),
  outputTokens: z.number().int().optional(),
  startedAt: IsoTimestamp.optional(),
  finishedAt: IsoTimestamp.optional(),
  error: z.string().optional(),
});
export type AgentStage = z.infer<typeof AgentStage>;

/** agentRuns/{runId} */
export const AgentRun = z.object({
  objectId: z.string().min(1),
  tag: ScriptTag,
  provider: LlmProvider,
  model: z.string().min(1).max(100),
  /** The overall prompt exactly as edited and sent — what produced this run. */
  prompt: z.string().min(1),
  /** 'pipeline@v{N}' from config, or 'request-override' (M16); 'stage-prompts@1' on old runs. */
  promptVersion: z.string(),
  /** The resolved spec this run executed (M16). Absent only on pre-M16 runs. */
  pipeline: PipelineSpec.optional(),
  /** The type's prompt addendum as it stood at run creation. */
  typePrompt: z.string().optional(),
  /** Set when the run was created by startScriptBatch (M17); groups the console view. */
  batchId: z.string().optional(),
  status: z.enum(['queued', 'running', 'done', 'error']),
  stages: z.array(AgentStage),
  /** The scripts whose drafts this run wrote, once done. */
  resultScriptIds: z.array(z.string()),
  totalInputTokens: z.number().int(),
  totalOutputTokens: z.number().int(),
  createdAt: IsoTimestamp,
  createdBy: Uid,
  finishedAt: IsoTimestamp.optional(),
  error: z.string().optional(),
});
export type AgentRun = z.infer<typeof AgentRun>;

export const StartScriptRunRequest = z.object({
  objectId: z.string().min(1).max(100),
  tag: ScriptTag.refine((t) => t !== 'preview', { message: "'preview' is not a script type" }),
  provider: LlmProvider,
  model: z.string().min(1).max(100),
  prompt: z.string().min(1).max(20_000),
  /**
   * Variant for the produced script ids — 'a1' keeps agent drafts apart from
   * hand-written '01'. API-only since N5 (no UI input): the id shape
   * object__mode__kind__variant is load-bearing for the app's audio cache,
   * so the segment stays even though nothing user-facing sets it.
   */
  variant: z.string().regex(/^[a-z0-9]{1,10}$/i).default('a1'),
  /** Advanced (M16): a one-run spec, outranking config/scriptPipeline. Recorded on the run. */
  pipeline: UpdatePipelineRequest.optional(),
});
// z.input, deliberately: callers may omit `variant` (the parse defaults it).
export type StartScriptRunRequest = z.input<typeof StartScriptRunRequest>;

export const StartScriptRunResponse = z.object({
  ok: z.literal(true),
  runId: z.string(),
});
export type StartScriptRunResponse = z.infer<typeof StartScriptRunResponse>;

// M14 (PLAN §3, decision 14): models are enumerated, not hardcoded. The
// console renders what the providers actually serve today; a retired model
// disappears from the dropdown instead of 404ing a run.

export const ListLlmModelsRequest = z.strictObject({});
export type ListLlmModelsRequest = z.infer<typeof ListLlmModelsRequest>;

export const LlmModelInfo = z.object({
  provider: LlmProvider,
  id: z.string().min(1).max(100),
  label: z.string().min(1).max(200),
});
export type LlmModelInfo = z.infer<typeof LlmModelInfo>;

export const ListLlmModelsResponse = z.object({
  models: z.array(LlmModelInfo),
  /** Per-provider fetch failures; the other provider's list still renders. */
  errors: z.array(z.object({ provider: LlmProvider, message: z.string() })),
});
export type ListLlmModelsResponse = z.infer<typeof ListLlmModelsResponse>;

// M17 (PLAN §8): the "M4 go" flow. One callable fans an object out into one
// run per enabled type, defaults coming from config/scriptgen so the only
// thing a human has to supply is the object.

/**
 * config/scriptgen — what "accept defaults" means. No `variant` since N5:
 * batches always write 'a1', so batch drafts stack versions on the same
 * script ids run after run, which is what the review diff wants. (An old
 * doc's leftover variant field is stripped by the non-strict parse.)
 */
export const ScriptgenDefaults = z.object({
  provider: LlmProvider,
  model: z.string().min(1).max(100),
  updatedAt: IsoTimestamp,
  updatedBy: Uid,
});
export type ScriptgenDefaults = z.infer<typeof ScriptgenDefaults>;

export const UpdateScriptgenDefaultsRequest = ScriptgenDefaults.omit({
  updatedAt: true,
  updatedBy: true,
});
export type UpdateScriptgenDefaultsRequest = z.infer<typeof UpdateScriptgenDefaultsRequest>;

export const StartScriptBatchRequest = z.object({
  objectId: z.string().min(1).max(100),
  /** Omitted: every enabled type, in sort order. */
  types: z.array(ScriptTag).min(1).max(20).optional(),
  /** Omitted: config/scriptgen. */
  provider: LlmProvider.optional(),
  model: z.string().min(1).max(100).optional(),
});
export type StartScriptBatchRequest = z.infer<typeof StartScriptBatchRequest>;

export const StartScriptBatchResponse = z.object({
  ok: z.literal(true),
  batchId: z.string(),
  runIds: z.array(z.string()),
});
export type StartScriptBatchResponse = z.infer<typeof StartScriptBatchResponse>;
