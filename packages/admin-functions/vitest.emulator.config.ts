import { defineConfig } from 'vitest/config';

// Specs that need the Firebase emulator suite. Invoked through
// `firebase emulators:exec`, which boots auth, functions and firestore, runs
// these and tears them down — they can never reach the real project.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.emulator.spec.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // The suites mutate shared emulator state (claims, grant docs); serial keeps
    // them independent without per-suite namespacing.
    fileParallelism: false,
  },
});
