/**
 * The admin codebase — the console's server side (frontend/PLAN.md).
 *
 * A second Firebase codebase, deliberately separate from functions/ (the phone
 * app's callables): separate runtime identity so a bug in `synthesize` never
 * holds Storage-write or AI credentials, separate deploy cadence so console work
 * cannot redeploy the endpoint sleeping people depend on, and its own App Check
 * posture and min-instances (the console can be cold; 2am synthesis cannot).
 *
 * Everything exported here is an admin callable behind the boundary in
 * guards.ts; boundary.spec.ts asserts that table-driven over the export set.
 */
// Must be the first import: global options are captured at endpoint
// declaration time, so init.js has to evaluate before any endpoint module.
import './init.js';

export { setAdminGrant } from './grants.js';
export { upsertVoiceCluster } from './clusters.js';
export { previewSynthesis } from './audition.js';
export { updateConfigLimits, updatePipeline, updateScriptgenDefaults } from './config.js';
export {
  adoptExperimentScript,
  agentRunWorker,
  startCorpusBatch,
  startScriptBatch,
  startScriptRun,
} from './agent.js';
export { listLlmModels } from './models.js';
export { upsertScriptType } from './script-types.js';
export {
  createScript,
  publishScript,
  publishScripts,
  rollbackScript,
  saveDraft,
  setScriptEnabled,
  updateScriptMetadata,
} from './scripts.js';
export { cacheScriptAudio, renderJobWorker, startRenderJob } from './renders.js';
export {
  approveOAuthAuthorization,
  getOAuthAuthorizeInfo,
  revokeOAuthGrant,
} from './oauth.js';
export { mcpServer } from './mcp.js';
