/**
 * Global options for the admin codebase — in a module of its own so it runs
 * FIRST. firebase-functions v2 captures global options at `onCall()`
 * declaration time, and ESM evaluates a module's dependencies before its own
 * statements — so when this call sat inline in index.ts below the
 * `export … from` lines, every endpoint was already declared by the time it
 * ran and the whole block was a silent no-op (prod ran as the compute default
 * with no maxInstances; PLAN §1 N1). index.ts imports this module before any
 * endpoint module; init.spec.ts pins the declared endpoints to these values.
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
