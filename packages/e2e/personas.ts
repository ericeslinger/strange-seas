// Fixed personas with hardcoded uids (PLAN §9) so journeys can reason about
// identity directly. Passwords are emulator-only, obviously.
export const PERSONAS = {
  /** Holds the claim AND the grant doc — the working admin. */
  ADMIN: {
    uid: 'e2e-admin',
    email: 'admin@e2e.test',
    password: 'e2e-password-admin',
  },
  /** Signed in, no grant. The journey that matters is theirs. */
  INTRUDER: {
    uid: 'e2e-intruder',
    email: 'intruder@e2e.test',
    password: 'e2e-password-intruder',
  },
} as const;

export const E2E_PORTS = {
  auth: 9199,
  functions: 5101,
  firestore: 8180,
} as const;

export const PROJECT = 'narrated-night-sky';
