import { defineConfig } from 'vitest/config';

// Unit specs only — no emulator, no network, no cent. Emulator-backed specs are
// named *.emulator.spec.ts and run through `npm run test:emulator`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    exclude: ['**/node_modules/**', '**/*.emulator.spec.ts'],
  },
});
