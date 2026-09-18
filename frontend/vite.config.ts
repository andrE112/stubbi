import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Configures the dev server and the production build. Test settings live in vitest.config.ts,
// so building the app (e.g. in Docker) doesn't need the test tools installed.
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
});
