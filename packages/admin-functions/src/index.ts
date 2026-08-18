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
import { getApps, initializeApp } from 'firebase-admin/app';
import { setGlobalOptions } from 'firebase-functions/v2';

if (getApps().length === 0) {
  initializeApp();
}
setGlobalOptions({
  region: 'us-central1',
  maxInstances: 4,
  // The identity this codebase runs as (PLAN §3, decision 13): Vertex, Firestore
  // and Storage rights live here and never on the app codebase's default
  // identity. The SA must exist before the first deploy that names it —
  // docs/gcp-gemini.md §3 is the gcloud block. The emulator ignores this.
  serviceAccount: 'nightsky-admin@narrated-night-sky.iam.gserviceaccount.com',
});

export { setAdminGrant } from './grants.js';
export { upsertVoiceCluster } from './clusters.js';
export { previewSynthesis } from './audition.js';
export { updateConfigLimits, updatePipeline, updateScriptgenDefaults } from './config.js';
export { agentRunWorker, startScriptBatch, startScriptRun } from './agent.js';
export { listLlmModels } from './models.js';
export { upsertScriptType } from './script-types.js';
export {
  createScript,
  publishScript,
  rollbackScript,
  saveDraft,
  setScriptEnabled,
  updateScriptMetadata,
} from './scripts.js';
