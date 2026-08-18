/**
 * The admin boundary (frontend/PLAN.md §7), in one place so every callable
 * behaves identically and the boundary spec can assert it table-driven.
 *
 * Order, always:
 *   1. requireAdmin      — unauthenticated → `unauthenticated`; no claim → `permission-denied`.
 *                          Before the payload is even looked at, so strangers learn nothing
 *                          about argument shapes.
 *   2. parseRequest      — zod at the door → `invalid-argument`.
 *   3. requireLiveGrant  — write paths only: re-read adminGrants/{uid}, because a revoked
 *                          claim lives in the ID token for up to an hour. Reads may trust
 *                          the claim; writes verify.
 */
import { getFirestore } from 'firebase-admin/firestore';
import { CallableRequest, HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';

import { AdminGrant } from '@nightsky/schema';

/** Auth + claim check. Returns the caller's uid. Never touches Firestore. */
export function requireAdmin(request: CallableRequest<unknown>): string {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Sign in to use the console.');
  }
  if (request.auth?.token?.['admin'] !== true) {
    throw new HttpsError('permission-denied', 'This account has no admin grant.');
  }
  return uid;
}

/** zod at the boundary. The flattened issues go back to the console, which is admin-only. */
export function parseRequest<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new HttpsError('invalid-argument', z.prettifyError(parsed.error));
  }
  return parsed.data;
}

/**
 * The revocation backstop: the claim says admin, but is the grant still live?
 * A revoked admin keeps a valid ID token for up to an hour; this is what makes
 * "locked out now" true on every write path regardless.
 */
export async function requireLiveGrant(uid: string): Promise<void> {
  const snapshot = await getFirestore().collection('adminGrants').doc(uid).get();
  const grant = snapshot.exists ? AdminGrant.safeParse(snapshot.data()) : null;
  if (!grant?.success || grant.data.revoked) {
    throw new HttpsError('permission-denied', 'This admin grant has been revoked.');
  }
}
