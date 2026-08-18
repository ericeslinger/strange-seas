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
setGlobalOptions({ region: 'us-central1', maxInstances: 4 });

export { setAdminGrant } from './grants.js';
export { upsertVoiceCluster } from './clusters.js';
export { previewSynthesis } from './audition.js';
export { updateConfigLimits } from './config.js';
export { agentRunWorker, startScriptRun } from './agent.js';
export {
  createScript,
  publishScript,
  rollbackScript,
  saveDraft,
  setScriptEnabled,
  updateScriptMetadata,
} from './scripts.js';
