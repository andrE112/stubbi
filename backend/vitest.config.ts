// Vitest configuration for the backend workspace (docs/architecture.md §11 testing strategy).
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // All test files share one test database. Some tests briefly change global state
    // (e.g. "only one active admin" deactivates the others), which made tests in other
    // files fail now and then. One file at a time costs a few seconds and removes that.
    fileParallelism: false,
    // config.ts reads process.env as soon as it's imported, so tests need these set
    // before any test file runs. TEST_DATABASE_URL lets CI point at its own database.
    env: {
      NODE_ENV: 'test',
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ?? 'postgresql://stubbi:stubbi@localhost:5432/stubbi_test',
      // Any value long enough to pass validation; tests sign and verify their own tokens.
      JWT_SECRET: 'test-only-secret-at-least-32-characters-long',
      TOTP_ENCRYPTION_KEY: '3b6ad898623d32b6edc319dbd3676018ed3f4fb7349c84500178c4683a4e7caa',
      // Uploaded test files go to the system's temporary folder, never to backend/uploads.
      // The folder name starts with a dot on purpose: downloads must work from a path like
      // that (Express's sendFile refuses dot folders unless it is given the folder as root).
      UPLOAD_DIR: path.join(os.tmpdir(), '.stubbi-test', 'uploads'),
    },
    // `npm run test:coverage`: which lines of the source the tests run (docs/architecture.md
    // §11). Only the app's own code counts, not the tests, their helpers or the generated Prisma client; the report is printed as a summary and
    // written as a web page to coverage/index.html.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/test-helpers.ts', 'src/generated/**'],
      reporter: ['text-summary', 'html'],
    },
  },
});
