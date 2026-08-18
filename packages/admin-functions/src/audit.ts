/**
 * The audit log (frontend/PLAN.md §6): append-only, admin-read, written by every
 * mutation this codebase performs. Publish power with no record of who used it is
 * the kind of thing you regret exactly once.
 */
import { getFirestore } from 'firebase-admin/firestore';

import { AuditAction, AuditEntry } from '@nightsky/schema';

export async function writeAudit(entry: {
  actorUid: string;
  action: AuditAction;
  target: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}): Promise<void> {
  const full: AuditEntry = { ...entry, at: new Date().toISOString() };
  // Firestore rejects explicit `undefined` values, and "no before" is exactly how a
  // first-time grant looks — drop absent snapshots rather than writing them.
  if (full.before === undefined) delete full.before;
  if (full.after === undefined) delete full.after;
  // Validated on the way in so a malformed entry fails the write, not the reader.
  await getFirestore().collection('auditLog').add(AuditEntry.parse(full));
}
