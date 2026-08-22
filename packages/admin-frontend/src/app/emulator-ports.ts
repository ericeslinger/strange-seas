// Emulator ports the DEV stack connects to (firebase.json). The e2e build swaps
// this file for emulator-ports.e2e.ts (angular.json fileReplacements) so the
// journey suite and a live dev session can run side by side on one machine.
export const EMULATOR_PORTS = {
  auth: 9099,
  functions: 5001,
  firestore: 8080,
  storage: 9299,
} as const;
