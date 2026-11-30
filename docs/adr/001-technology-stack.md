# ADR-001: Technology stack

- **Status:** Accepted
- **Proposed on:** 2026-09-15
- **Decided on:** 2026-09-18
- **Revised:** 2026-09-18: styling changed to SCSS at the author's request

## Context

The author set these requirements:

- **React 19.3** for the frontend, **Node.js 24.21.0 LTS** for the backend, **PostgreSQL** as the database, **Docker**, and **TypeScript** on both sides.
- The author is new to React and Node.js: keep things simple and use only large, well-maintained packages ([ADR-002](002-minimal-dependencies.md)).
- The app runs on the author's laptop for the defence ([ADR-008](008-docker-deployment.md)).

Versions were checked against npm, nodejs.org and postgresql.org on 2026-09-15.

## Decision

| Area | Choice | Version line |
|---|---|---|
| Language | TypeScript, `strict` mode | **5.9.x** (see below) |
| UI library | React + React DOM | **19.3** |
| Frontend build & dev server | Vite + `@vitejs/plugin-react` | 8.x / 6.x |
| Routing & data loading | React Router, *data mode* (`createBrowserRouter`, loaders, actions) | 8.x |
| Styling | SCSS Modules compiled by Dart Sass (`sass`), design tokens as CSS custom properties | 1.x |
| Shared validation | Zod | 4.x |
| Backend runtime | Node.js | **24.21.0 LTS** |
| Backend framework | Express | 5.x |
| ORM | Prisma with `@prisma/adapter-pg` ([ADR-005](005-prisma-postgresql.md)) | 7.x |
| Database | PostgreSQL | **18** |
| Tests | Vitest; React Testing Library + jsdom; Playwright | 5.x; 16.x; current |
| Code quality | ESLint + typescript-eslint + eslint-plugin-react-hooks; Prettier | 10.x; 8.x; 7.x; current |
| Package manager | npm workspaces (ships with Node.js) ([ADR-003](003-monorepo-structure.md)) | — |
| Containers | Docker + Docker Compose | — |
| CI | GitHub Actions | — |

Exact versions are pinned in `package.json` and `package-lock.json` in Step 2; the Node.js version is pinned in `.nvmrc` and `engines`.

### How TypeScript runs

- **Backend:** Node.js 24 runs `.ts` files directly with its built-in *type stripping* (stable since v24.12). There is no `ts-node`, `tsx` or compile step in development or in the Docker image: `node --watch src/server.ts`.
  This only works for TypeScript syntax that can simply be erased. So the project uses `erasableSyntaxOnly: true`: no `enum` (use `as const` objects or Zod enums), no `namespace`, no constructor parameter properties. Relative imports include the `.ts` extension.
- **Frontend:** Vite compiles TypeScript for the browser.
- **Type checking:** `tsc --noEmit` in each workspace, locally and in CI.
- **Step 2 spike:** confirm that Prisma 7's generated client runs under type stripping. If it doesn't, use `tsx` only for the backend (dev + container) and record that in a new ADR. *Outcome (Step 2): it runs. The backend starts with plain `node src/server.ts`, in development and in the Docker image, so no `tsx` was needed.*

### Why TypeScript 5.9 and not 7.0

TypeScript 7.0 (the new native compiler) is out, but typescript-eslint doesn't support it yet: TS 7.0 has no stable programmatic API. The project pins **5.9.x** and moves to 7.x once the linting tools support it.

### Why Prisma 7 and not 8

Prisma 8 is still a release candidate, even though npm's `latest` tag points to it. Prisma 7 is the stable line and gets fixes for 12 months, which covers the thesis.

## Consequences

- ✅ Matches the author's requirements; one language across the stack, with shared validation schemas.
- ✅ Very few moving parts: no backend build step, no extra TypeScript runner, no separate package manager.
- ✅ Every choice is a mainstream, well-documented project with many learning resources.
- ❌ The erasable-syntax rule forbids a few TypeScript features (`enum`, parameter properties) that tutorials sometimes use.
- ❌ Two planned upgrades later (TypeScript 7, Prisma 8), each done in its own PR when tooling is ready.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| NestJS | Steep learning curve (decorators, dependency injection) and many packages; see [ADR-004](004-modular-monolith.md) |
| Fastify | Good and fast, but Express has more beginner material and is the most widely known Node.js framework |
| Next.js / React Router framework mode | Mixes server and client code; a separate SPA and API are easier to learn and to describe in the thesis |
| `tsx` or a `tsc` build for the backend | Unnecessary on Node.js 24; kept only as a fallback |
| TypeScript 7.0 | Not yet supported by typescript-eslint |
| Prisma 8 (RC) | Not yet generally available |
| pnpm | Extra tool to install; npm workspaces are enough for three packages |
