import { config } from 'zod';

// Zod settings for the browser. main.tsx imports this file first, before anything from
// @stubbi/shared: Zod reads the setting when a schema is *created*, and importing shared
// creates all its schemas. (That's also why this can't live in shared.)
//
// The demo's Content-Security-Policy (docker/security-headers.conf) forbids `eval` and
// `new Function`. Zod would test whether it may build faster checks with `new Function`;
// the browser refuses, Zod catches that and uses its normal checks, but the browser still
// reports the refusal as a policy violation on every page load. `jitless` skips the test:
// Zod uses the normal checks straight away, as it would anyway.
//
// It must be the same copy of Zod that shared uses, so frontend/package.json pins the same
// version as shared/package.json (zod-version.test.ts checks that).
config({ jitless: true });
