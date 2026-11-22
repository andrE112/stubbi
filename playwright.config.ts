// End-to-end tests: a real browser against the running app (docs/architecture.md §11).
// Locally: needs the development database (`npm run db:up`), then `npm run test:e2e`.
// In CI (GitHub Actions `e2e` job) the database is a service container.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // Resets the demo accounts before the suite runs, so it can be repeated.
  globalSetup: './e2e/global-setup.ts',
  // Removes the accounts and categories the tests created.
  globalTeardown: './e2e/global-teardown.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // One browser at a time in CI keeps the shared dev servers and database predictable.
  workers: process.env.CI ? 1 : undefined,
  // In CI, also write an HTML report; the workflow uploads it when a test fails.
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Start the backend and frontend dev servers, or reuse ones that are already running.
  webServer: [
    {
      command: 'npm run dev:backend',
      url: 'http://localhost:3000/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      // These tests log in many times from one address (each staff login twice: the
      // password, then the two-factor code); the real limit (10 per 15 minutes) would make
      // repeated runs fail.
      env: { LOGIN_RATE_LIMIT: '1000' },
    },
    {
      command: 'npm run dev:frontend',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
