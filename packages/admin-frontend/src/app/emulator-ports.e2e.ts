// The e2e suite's own emulator ports (firebase.e2e.json) — see emulator-ports.ts.
export const EMULATOR_PORTS = {
  auth: 9199,
  functions: 5101,
  firestore: 8180,
  storage: 9599,
} as const;
