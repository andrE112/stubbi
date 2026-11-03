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
  },
});
