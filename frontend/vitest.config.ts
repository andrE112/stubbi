import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Vitest settings for the frontend (docs/architecture.md §11).
export default defineConfig({
  plugins: [react()],
  test: {
    // Simulates a browser DOM in Node.js, so component tests can render into it.
    environment: 'jsdom',
    // Adds what jsdom lacks, e.g. the <dialog> methods (src/test/setup.ts).
    setupFiles: ['./src/test/setup.ts'],
    // `npm run test:coverage`: which lines of the source the tests run (docs/architecture.md
    // §11). Only the app's own code counts, not the tests and their helpers (src/test/); the report is printed as a summary and
    // written as a web page to coverage/index.html.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**'],
      reporter: ['text-summary', 'html'],
    },
  },
});
