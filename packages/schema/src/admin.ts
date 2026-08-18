import { z } from 'zod';

import { IsoTimestamp, Uid } from './common.js';

// Authorization (frontend/PLAN.md §7). Enforcement is the `admin: true` custom claim;
// the *record* is adminGrants/{uid}. One callable, setAdminGrant, writes both — and on
// revoke also calls revokeRefreshTokens, because a claim lives in the ID token for up
// to an hour and "locked out within the hour" is not good enough for an abuse response.
// Write-path callables re-read the grant doc rather than trusting the claim alone.

/** adminGrants/{uid} — who may hold the claim, granted by whom, and why. */
export const AdminGrant = z.object({
  uid: Uid,
  grantedBy: Uid,
  grantedAt: IsoTimestamp,
  reason: z.string().min(1).max(1000),
  /** Set (with when/by) instead of deleting the doc, so revocation leaves a record. */
  revoked: z.boolean(),
  revokedBy: Uid.optional(),
  revokedAt: IsoTimestamp.optional(),
});
export type AdminGrant = z.infer<typeof AdminGrant>;

export const SetAdminGrantRequest = z.object({
  uid: Uid,
  admin: z.boolean(),
  reason: z.string().min(1).max(1000),
});
export type SetAdminGrantRequest = z.infer<typeof SetAdminGrantRequest>;
