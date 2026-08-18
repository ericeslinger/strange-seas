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
 * Stage names come from the pipeline spec (M16) plus the two fixed mode-shift
 * stages, so this is a slug, not an enum — the run doc's stages mirror
 * whatever spec the run resolved.
 */
export const AgentStageName = z.string().regex(/^[a-z][a-z0-9-]{1,40}$/);
export type AgentStageName = z.infer<typeof AgentStageName>;

/** The two structural stages appended after the editable chain. */
export const MODE_SHIFT_STAGES = ['tone-shift-sleep', 'tone-shift-stargazing'] as const;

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
  /** Variant for the produced script ids — 'a1' keeps agent drafts apart from hand-written '01'. */
  variant: z.string().regex(/^[a-z0-9]{1,10}$/i).default('a1'),
  /** Advanced (M16): a one-run spec, outranking config/scriptPipeline. Recorded on the run. */
  pipeline: UpdatePipelineRequest.optional(),
});
export type StartScriptRunRequest = z.infer<typeof StartScriptRunRequest>;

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
