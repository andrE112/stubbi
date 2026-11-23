import { defineConfig } from 'vitest/config';

// Vitest settings for the shared package (docs/architecture.md §11). The defaults are fine
// for running the tests; only the coverage report needs settings.
export default defineConfig({
  test: {
    // `npm run test:coverage`: which lines of the source the tests run (docs/architecture.md
    // §11). Only the app's own code counts, not the tests; the report is printed as a summary and
    // written as a web page to coverage/index.html.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      reporter: ['text-summary', 'html'],
    },
  },
});
