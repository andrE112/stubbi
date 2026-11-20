import { defineConfig, globalIgnores } from 'eslint/config';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default defineConfig([
  globalIgnores([
    '**/node_modules/',
    '**/dist/',
    '**/coverage/',
    'backend/src/generated/',
    'test-results/',
    'playwright-report/',
    '.claude/',
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // The demo's Content-Security-Policy forbids running strings as code
    // (docker/security-headers.conf), so our own code never does it.
    rules: { 'no-eval': 'error', 'no-new-func': 'error', 'no-implied-eval': 'error' },
  },
  {
    // React rules only for the frontend.
    files: ['frontend/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
  },
]);
