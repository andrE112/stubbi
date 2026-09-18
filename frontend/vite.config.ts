import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// `vitest/config` re-exports Vite's own `defineConfig` plus an extra `test`
// option, so this one file configures the dev server, the production build
// and Vitest together.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Fail instead of silently picking another port, so it's always at :5173.
    strictPort: true,
    proxy: {
      // Forwards API calls to the backend during development, so the browser
      // only ever talks to one origin (docs/architecture.md §1).
      '/api': 'http://localhost:3000',
    },
  },
  preview: {
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
  test: {
    // Simulates a browser DOM in Node.js, so component tests can render into it.
    environment: 'jsdom',
  },
});
