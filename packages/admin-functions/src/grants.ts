/**
 * The one place the admin claim is written (frontend/PLAN.md §7). Enforcement is
 * the custom claim; the record is adminGrants/{uid}; this callable writes both,
 * and nothing else ever sets the claim. The first grant cannot come from here —
 * that is tools/bootstrap_admin.mjs, run once out-of-band.
 */
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { AdminGrant, SetAdminGrantRequest } from '@nightsky/schema';

import { writeAudit } from './audit.js';
import { parseRequest, requireAdmin, requireLiveGrant } from './guards.js';

export const setAdminGrant = onCall(async (request) => {
  const actor = requireAdmin(request);
  const payload = parseRequest(SetAdminGrantRequest, request.data);
  await requireLiveGrant(actor);

  // Revoking yourself while you may be the only admin is almost certainly a
  // mistake, and recovery would mean re-running the out-of-band bootstrap.
  if (!payload.admin && payload.uid === actor) {
    throw new HttpsError(
      'failed-precondition',
      'Refusing self-revocation — have another admin revoke you, or use the bootstrap script.',
    );
  }

  const db = getFirestore();
  const auth = getAuth();
  const grantRef = db.collection('adminGrants').doc(payload.uid);
  const before = (await grantRef.get()).data();
  const now = new Date().toISOString();

  if (payload.admin) {
    const grant: AdminGrant = {
      uid: payload.uid,
      grantedBy: actor,
      grantedAt: now,
      reason: payload.reason,
      revoked: false,
    };
    await auth.setCustomUserClaims(payload.uid, { admin: true });
    await grantRef.set(AdminGrant.parse(grant));
  } else {
    await auth.setCustomUserClaims(payload.uid, null);
    // Keep the grant history rather than deleting: revocation leaves a record.
    await grantRef.set(
      { revoked: true, revokedBy: actor, revokedAt: now },
      { merge: true },
    );
    // The claim lives in the ID token for up to an hour; killing the refresh
    // tokens caps the exposure at the token's own remaining life instead.
    await auth.revokeRefreshTokens(payload.uid);
  }

  await writeAudit({
    actorUid: actor,
    action: 'grant.set',
    target: payload.uid,
    before,
    after: { admin: payload.admin, reason: payload.reason },
  });
  return { ok: true as const };
});
