import { z } from 'zod';

import { IsoTimestamp, Uid } from './common.js';

// The audit log (frontend/PLAN.md §6): append-only, admin-read, never client-write.
// Every publish, rollback, grant change, cluster remap and audition writes one entry.
// Without it, "who changed this and when" is unanswerable.

export const AuditAction = z.enum([
  'grant.set',
  'script.create',
  'script.saveDraft',
  'script.publish',
  'script.publishMany',
  'script.rollback',
  'script.updateMetadata',
  'script.setEnabled',
  'cluster.update',
  'audition',
  'config.updateLimits',
  'agentRun.start',
  'scriptType.upsert',
  'pipeline.update',
  'agentRun.startBatch',
  'agentRun.startCorpusBatch',
  'agentRun.adoptExperiment',
  'config.updateScriptgen',
  'tts.cache',
  'tts.startRenderJob',
  'oauth.approve',
  'oauth.revoke',
]);
export type AuditAction = z.infer<typeof AuditAction>;

/** auditLog/{entryId} */
export const AuditEntry = z.object({
  actorUid: Uid,
  action: AuditAction,
  /** What was acted on: a script id, a cluster id, a uid, a run id. */
  target: z.string().min(1).max(300),
  /** Small snapshots, not whole documents — enough to answer "what changed". */
  before: z.record(z.string(), z.unknown()).optional(),
  after: z.record(z.string(), z.unknown()).optional(),
  at: IsoTimestamp,
});
export type AuditEntry = z.infer<typeof AuditEntry>;
