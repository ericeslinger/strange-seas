import { z } from 'zod';

import { IsoTimestamp, Uid } from './common.js';
import { PipelineSpec, StageGenSettings, StageId, UpdatePipelineRequest } from './pipeline.js';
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
  /**
   * An experiment run (the Lab page): the worker writes NO draft — the output
   * stays here as finalText, reviewed in the Lab's viewer, and only
   * adoptExperimentScript turns it into a draft on the real script.
   */
  experiment: z.boolean().optional(),
  status: z.enum(['queued', 'running', 'done', 'error']),
  stages: z.array(AgentStage),
  /**
   * What flowed out of the last stage — the script as it would have been
   * drafted (for a fact-check final stage, the CORRECTED text, which the raw
   * stage output does not preserve). Absent on runs from before this field.
   */
  finalText: z.string().optional(),
  /**
   * Which research/{objectId}/sources docs fed {{sources}} — empty array
   * means the run was grounded in the catalog row and model memory alone.
   * Absent on runs from before the sources plumbing.
   */
  researchSourceIds: z.array(z.string()).optional(),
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
  /** Advanced (M16): a one-run spec, outranking config/scriptPipeline. Recorded on the run. */
  pipeline: UpdatePipelineRequest.optional(),
  /**
   * Per-stage generation overrides (N9a/N10, the Lab page), keyed by stage id
   * in the resolved spec — an unknown key is refused so a typo cannot silently
   * run the wrong experiment. Merged onto the resolved spec's stages, so the
   * run doc records exactly what each stage ran with.
   */
  stageSettings: z.record(StageId, StageGenSettings).optional(),
  /** Lab run: no draft is written; the output stays on the run as finalText. */
  experiment: z.boolean().optional(),
});
// No `variant` knob: the produced script id is object__sleep__any__{tag} — the TYPE is the
// variant, so each type is its own script and a re-run of the same type stacks versions on it.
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

/**
 * A corpus build: many objects × many types in one press (PLAN N15).
 *
 * `startScriptBatch` covers one object's typed set, which is the unit of "write this object
 * properly". This is the unit of "write the tier-1 corpus", and the difference is not just
 * scale — it needs `skipExisting`, because a corpus build is run repeatedly as the catalogue
 * and the pipeline change, and a second press must not stack a version on three thousand
 * scripts that were already fine.
 */
export const StartCorpusBatchRequest = z.object({
  objectIds: z.array(z.string().min(1).max(100)).min(1).max(1000),
  /** Omitted: every enabled type, in sort order. */
  types: z.array(ScriptTag).min(1).max(20).optional(),
  provider: LlmProvider.optional(),
  model: z.string().min(1).max(100).optional(),
  /**
   * Skip an (object, type) that already has a script. Default true, and the default is the
   * point: the natural way to use this is to press it again after adding objects or changing
   * a prompt, and the natural expectation is that it fills the gaps.
   */
  skipExisting: z.boolean().optional(),
});
export type StartCorpusBatchRequest = z.infer<typeof StartCorpusBatchRequest>;

/**
 * How many runs one press may create.
 *
 * Not a cost guard — a corpus build is a few tens of dollars end to end (N15) — but a
 * blast-radius one. Each run is a Firestore document that triggers a 540-second function, so
 * a mis-click on "select all" with every type ticked would queue thousands of them with no
 * way to call them back that is easier than deleting documents. A refusal that says how many
 * it would have been is recoverable; a silent truncation is not.
 */
export const MAX_CORPUS_BATCH_RUNS = 250;

export const StartCorpusBatchResponse = z.object({
  ok: z.literal(true),
  batchId: z.string(),
  runIds: z.array(z.string()),
  /** (object, type) pairs that already had a script and were left alone. */
  skipped: z.number().int(),
});
export type StartCorpusBatchResponse = z.infer<typeof StartCorpusBatchResponse>;

// The Lab's adoption path: an experiment run's finalText becomes an agent
// draft on the real script — same provenance shape as a normal run's draft,
// and still nothing reaches a listener without a human pressing publish.

export const AdoptExperimentScriptRequest = z.object({
  runId: z.string().min(1).max(100),
});
export type AdoptExperimentScriptRequest = z.infer<typeof AdoptExperimentScriptRequest>;

export const AdoptExperimentScriptResponse = z.object({
  ok: z.literal(true),
  scriptId: z.string(),
});
export type AdoptExperimentScriptResponse = z.infer<typeof AdoptExperimentScriptResponse>;
