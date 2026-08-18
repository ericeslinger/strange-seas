// Shared plumbing for *.emulator.spec.ts: emulator-backed accounts, tokens and
// callable invocation over HTTP. Test-only; never bundled.
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

export const PROJECT = 'narrated-night-sky';
const FUNCTIONS = process.env.FUNCTIONS_EMULATOR_ORIGIN ?? 'http://127.0.0.1:5001';
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099';
const base = `${FUNCTIONS}/${PROJECT}/us-central1`;

// The Admin SDK talks to the emulators through the env vars emulators:exec sets;
// the fallbacks make a bare `vitest run` against hand-started emulators work too.
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
if (getApps().length === 0) {
  initializeApp({ projectId: PROJECT });
}

export const db = getFirestore();
export const adminAuth = getAuth();

export interface Account {
  uid: string;
  email: string;
  idToken: string;
}

async function authRest(endpoint: string, body: unknown): Promise<any> {
  const response = await fetch(
    `http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:${endpoint}?key=any`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  const json = (await response.json()) as any;
  if (!response.ok) throw new Error(`auth emulator ${endpoint}: ${JSON.stringify(json)}`);
  return json;
}

export async function createAccount(name: string): Promise<Account> {
  const email = `${name}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  const r = await authRest('signUp', { email, password: 'password123', returnSecureToken: true });
  return { uid: r.localId, email, idToken: r.idToken };
}

/** Sign in again — claims only reach the ID token minted after they were set. */
export async function refreshToken(account: Account): Promise<void> {
  const r = await authRest('signInWithPassword', {
    email: account.email,
    password: 'password123',
    returnSecureToken: true,
  });
  account.idToken = r.idToken;
}

/** Claim + grant doc + fresh token: what a working admin looks like. */
export async function makeAdmin(account: Account, withGrantDoc = true): Promise<void> {
  await adminAuth.setCustomUserClaims(account.uid, { admin: true });
  if (withGrantDoc) {
    await db.collection('adminGrants').doc(account.uid).set({
      uid: account.uid,
      grantedBy: 'spec',
      grantedAt: new Date().toISOString(),
      reason: 'emulator spec setup',
      revoked: false,
    });
  }
  await refreshToken(account);
}

export interface CallResult {
  httpStatus: number;
  result?: any;
  error?: { message?: string; status?: string };
}

export async function call(
  name: string,
  data: unknown,
  token: string | null,
): Promise<CallResult> {
  const response = await fetch(`${base}/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ data }),
  });
  const body = (await response.json()) as any;
  return { httpStatus: response.status, ...body };
}
