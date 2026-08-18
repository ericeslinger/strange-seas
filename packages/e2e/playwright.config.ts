import { defineConfig, devices } from '@playwright/test';

// Two deliberate decisions, both borrowed from hubbub-club where they were
// learned the hard way:
// - NO `webServer` block: the emulator suite needs readiness/warmup logic
//   Playwright's webServer can't express. scripts/e2e.sh owns startup/teardown.
// - `workers: 1`: journeys share one emulator dataset; serializing avoids
//   interleaving flakes.
export default defineConfig({
  testDir: './src/journeys',
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  outputDir: './test-results',
  use: {
    baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:4300',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
});
