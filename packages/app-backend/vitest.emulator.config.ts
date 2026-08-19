import { defineConfig } from "vitest/config";

/**
 * Specs that need the Firebase emulator suite running.
 *
 * Invoked through `firebase emulators:exec`, which boots auth, functions and firestore, runs these
 * and tears them down — so they cannot reach the real project or a paid API by mistake.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.emulator.spec.ts"],
    // A cold emulator plus four function cold-starts is slower than the 5s default.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
