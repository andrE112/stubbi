# ADR-003: Monorepo with npm workspaces: `frontend`, `backend`, `shared`

- **Status:** Accepted
- **Proposed on:** 2026-11-30
- **Decided on:** 2026-11-30

**History**

| Date | Event |
|---|---|
| 2026-09-15 | First proposed |
| 2026-09-18 | That version was accepted |
| 2026-11-30 | The author reopened this ADR so it describes the code as built: `shared/` also holds small pure functions that both sides need, not only schemas, constants and types. The earlier rule is kept below under *Alternatives considered* and in git history |
| 2026-11-30 | The author accepted the revised version |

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
    shared["shared<br/>Zod schemas, enums, types,<br/>pure rule functions"]
    frontend["frontend<br/>React"]
    backend["backend<br/>Express"]
    frontend -->|"imports"| shared
    backend -->|"imports"| shared
```

**Rules for `shared`:**

- Contains **Zod schemas, constant lists (roles, statuses, priorities, limits) and TypeScript types** derived from them,
- and **small pure functions** that the frontend and the backend must both apply in the same way, so a rule exists once. *Pure* means: the result depends only on the arguments, with no database, network, clock or storage access (the current time is passed in). Examples: `dueDates()` and `slaState()` (a ticket's deadlines and whether it is overdue), `mentionTargets()` (who an @-mention reaches), `summarizeRatings()`, `defineSort()` (which columns a list may sort by), `allowedExtension()` and `cleanFileName()` (the upload allow-list), and the words for statuses and priorities (`labels.ts`, also used by the CSV export).
- Each such function is tested in `shared/` itself (`*.test.ts` next to it).
- No React, no Express, no Node.js-only APIs, so it runs in both the browser and Node.js.
- Published to the other workspaces as **TypeScript source** (`"exports": { ".": "./src/index.ts" }`). Vite compiles it for the frontend; Node.js strips its types for the backend. This works because npm links the workspace into `node_modules` with a symlink that resolves to the real `shared/` folder.
- The backend Docker image must keep this workspace link (install with `npm ci` inside the workspace layout), not copy `shared` into `node_modules`.

**Root scripts** run a command across all workspaces: `npm run lint`, `npm run typecheck`, `npm test`. Individual workspaces are targeted with `-w`, e.g. `npm run dev -w backend`.

## Consequences

- ✅ A change to an API shape shows up as type errors in both frontend and backend immediately.
- ✅ A rule both sides apply (when a ticket is overdue, who a mention reaches) is written and tested once, so the page and the API can't disagree.
- ✅ One `npm install`, one lockfile, one PR per feature across all layers.
- ✅ No extra tooling: npm ships with Node.js.
- ❌ No build caching or task orchestration (like Turborepo or Nx). Not needed for three small packages.
- ❌ The Docker build must copy the workspace layout correctly (handled once in Step 2).
- ❌ `shared/` grows with the features. Only code that both sides really use belongs there; a rule only the backend applies stays in its module.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| Two separate repositories | Shared types would need publishing or copying; changes to one feature would span two PRs |
| `apps/` + `packages/` layout | Common in bigger monorepos, but `frontend/`, `backend/`, `shared/` are clearer for three packages |
| pnpm / Yarn workspaces | Extra tool to install; no benefit at this size |
| Turborepo / Nx | Solves build performance problems this project doesn't have |
| Only schemas, constants and types in `shared` (the version accepted on 2026-09-18) | Rules both sides need, such as the overdue rule, would be written twice, in the backend and in the frontend, and could drift apart; the API's answer and the page would then disagree |
| Compiling `shared` to JavaScript first | Extra build step and watch process; unnecessary with Vite and Node.js type stripping |
