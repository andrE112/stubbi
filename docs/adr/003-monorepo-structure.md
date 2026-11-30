# ADR-003: Monorepo with npm workspaces: `frontend`, `backend`, `shared`

- **Status:** Accepted
- **Proposed on:** 2026-09-15
- **Decided on:** 2026-09-18

## Context

- Frontend and backend must agree on request and response shapes, enums (roles, statuses, priorities) and validation rules. If each side defines them separately, they drift apart.
- One developer works on both sides, often in the same PR.
- The author is a beginner, so folder names should be self-explanatory.

## Decision

One Git repository with three **npm workspaces**:

```text
stubbi/
├── package.json          # "workspaces": ["shared", "backend", "frontend"] + root scripts
├── package-lock.json     # one lockfile for everything
├── tsconfig.base.json    # shared TypeScript settings
├── eslint.config.js      # one lint config
├── compose.yaml          # development services (PostgreSQL, Mailpit)
├── compose.prod.yaml     # full app for the laptop demo
├── frontend/             # @stubbi/frontend: React app
├── backend/              # @stubbi/backend: Express API
├── shared/               # @stubbi/shared: code used by both
└── docs/
```

```mermaid
flowchart LR
    shared["shared<br/>Zod schemas, enums, types"]
    frontend["frontend<br/>React"]
    backend["backend<br/>Express"]
    frontend -->|"imports"| shared
    backend -->|"imports"| shared
```

**Rules for `shared`:**

- Contains only **Zod schemas, constant lists (roles, statuses, priorities) and TypeScript types** derived from them.
- No React, no Express, no Node.js-only APIs, so it runs in both the browser and Node.js.
- Published to the other workspaces as **TypeScript source** (`"exports": { ".": "./src/index.ts" }`). Vite compiles it for the frontend; Node.js strips its types for the backend. This works because npm links the workspace into `node_modules` with a symlink that resolves to the real `shared/` folder.
- The backend Docker image must keep this workspace link (install with `npm ci` inside the workspace layout), not copy `shared` into `node_modules`.

**Root scripts** run a command across all workspaces: `npm run lint`, `npm run typecheck`, `npm test`. Individual workspaces are targeted with `-w`, e.g. `npm run dev -w backend`.

## Consequences

- ✅ A change to an API shape shows up as type errors in both frontend and backend immediately.
- ✅ One `npm install`, one lockfile, one PR per feature across all layers.
- ✅ No extra tooling: npm ships with Node.js.
- ❌ No build caching or task orchestration (like Turborepo or Nx). Not needed for three small packages.
- ❌ The Docker build must copy the workspace layout correctly (handled once in Step 2).

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| Two separate repositories | Shared types would need publishing or copying; changes to one feature would span two PRs |
| `apps/` + `packages/` layout | Common in bigger monorepos, but `frontend/`, `backend/`, `shared/` are clearer for three packages |
| pnpm / Yarn workspaces | Extra tool to install; no benefit at this size |
| Turborepo / Nx | Solves build performance problems this project doesn't have |
| Compiling `shared` to JavaScript first | Extra build step and watch process; unnecessary with Vite and Node.js type stripping |
