import { describe, expect, it } from 'vitest';

import * as adminFunctions from './index.js';
import { expectHttpsError, runCallable } from './testing/helpers.js';

// The boundary proof (frontend/PLAN.md §9), table-driven over the entire
// callable surface. hubbub asserts two rows per callable; we need three,
// because we have a role:
//   1. anonymous                → unauthenticated  (before the payload is read)
//   2. signed in, no claim      → permission-denied
//   3. admin claim, garbage     → invalid-argument (zod before any Firestore/paid work —
//                                 the grant re-read comes after the parse, so these three
//                                 rows run without an emulator)
// Plus the export-set assertion: a new callable fails this suite until someone
// writes down what it does when a stranger calls it.

type AnyCallable = Parameters<typeof runCallable>[0];

const CALLABLES: [string, AnyCallable][] = [
  ['setAdminGrant', adminFunctions.setAdminGrant],
  ['createScript', adminFunctions.createScript],
  ['saveDraft', adminFunctions.saveDraft],
  ['publishScript', adminFunctions.publishScript],
  ['publishScripts', adminFunctions.publishScripts],
  ['rollbackScript', adminFunctions.rollbackScript],
  ['updateScriptMetadata', adminFunctions.updateScriptMetadata],
  ['setScriptEnabled', adminFunctions.setScriptEnabled],
  ['upsertVoiceCluster', adminFunctions.upsertVoiceCluster],
  ['previewSynthesis', adminFunctions.previewSynthesis],
  ['updateConfigLimits', adminFunctions.updateConfigLimits],
  ['startScriptRun', adminFunctions.startScriptRun],
  ['adoptExperimentScript', adminFunctions.adoptExperimentScript],
  ['listLlmModels', adminFunctions.listLlmModels],
  ['upsertScriptType', adminFunctions.upsertScriptType],
  ['updatePipeline', adminFunctions.updatePipeline],
  ['startScriptBatch', adminFunctions.startScriptBatch],
  ['startCorpusBatch', adminFunctions.startCorpusBatch],
  ['updateScriptgenDefaults', adminFunctions.updateScriptgenDefaults],
  ['cacheScriptAudio', adminFunctions.cacheScriptAudio],
  ['startRenderJob', adminFunctions.startRenderJob],
  ['getOAuthAuthorizeInfo', adminFunctions.getOAuthAuthorizeInfo],
  ['approveOAuthAuthorization', adminFunctions.approveOAuthAuthorization],
  ['revokeOAuthGrant', adminFunctions.revokeOAuthGrant],
];

describe.each(CALLABLES)('%s boundary', (_name, fn) => {
  it('rejects anonymous callers before validating anything', async () => {
    await expectHttpsError(runCallable(fn, 'total garbage'), 'unauthenticated');
  });

  it('rejects signed-in non-admins with permission-denied', async () => {
    await expectHttpsError(
      runCallable(fn, 'total garbage', { uid: 'user-1' }),
      'permission-denied',
    );
  });

  it('rejects malformed payloads from admins with invalid-argument', async () => {
    await expectHttpsError(
      runCallable(fn, 'total garbage', { uid: 'admin-1', token: { admin: true } }),
      'invalid-argument',
    );
  });
});

// Non-callable exports whose boundaries are proven in dedicated specs:
//  - agentRunWorker / renderJobWorker: Firestore triggers (only admin callables/MCP can create their docs)
//  - mcpServer: Streamable HTTP OAuth 2.1 endpoint (proven in mcp.spec.ts and mcp.emulator.spec.ts)
const NON_CALLABLES = new Set(['agentRunWorker', 'renderJobWorker', 'mcpServer']);

describe('the callable surface', () => {
  it('is exactly the deployed export set (names are frozen)', () => {
    expect(CALLABLES.map(([name]) => name).sort()).toEqual(
      Object.keys(adminFunctions)
        .filter((name) => !NON_CALLABLES.has(name))
        .sort(),
    );
  });
});
