import { defineConfig } from "vitest/config";

/**
 * Unit specs only — everything that runs without an emulator, a network, or a cent.
 *
 * Emulator-backed specs are named `*.emulator.spec.ts` and excluded here, because these are meant
 * to be fast enough to run on every commit and those are not.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.spec.ts"],
    exclude: ["**/node_modules/**", "**/*.emulator.spec.ts"],
  },
});
