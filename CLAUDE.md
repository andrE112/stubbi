# CLAUDE.md — Stubbi

Stubbi is a web-based ticket management system built as a **diploma thesis project**. It lets users create, assign, track and resolve support requests, with role-appropriate access. The author specifies features incrementally — never invent scope; propose, then wait for confirmation.

- Idea, roles, lifecycle, features, permissions: [docs/vision-and-features.md](docs/vision-and-features.md)
- Architecture and dependency table: [docs/architecture.md](docs/architecture.md)
- Decisions and their reasons: [docs/adr/](docs/adr/README.md)
- API rules: [docs/api-conventions.md](docs/api-conventions.md)
- Step-by-step plan and current status: [docs/roadmap.md](docs/roadmap.md)
- Branching, PRs, Definition of Done, agent/skill usage: [docs/development-workflow.md](docs/development-workflow.md)

## Mandatory working rules

These apply in every session, without being reminded.

1. **Docs are part of every change.** The repo must always contain up-to-date Markdown docs explaining the idea, features and architecture. Use Mermaid diagrams where a picture explains structure or flow better than prose. Any change to architecture, data model, features, roles or workflow updates the matching file in `docs/` in the same PR (mapping table in `docs/development-workflow.md`).
2. **Never commit to `main`.** Every change goes on a new branch (`feature/…`, `fix/…`, `docs/…`, `chore/…`, `refactor/…`, `test/…`), is committed there, pushed, and merged into `main` through a pull request. The author reviews and merges. **Merged branches are deleted:** GitHub deletes the remote branch automatically (repository setting *Automatically delete head branches*), and Claude deletes the local copy (`git switch main`, `git pull`, `git branch -d <branch>`, `git fetch --prune`) as soon as it notices the merge. Unmerged branches are never deleted without the author's go-ahead.
3. **Use subagents where they pay off, not by default.** Good fits: backend and frontend of a feature built in parallel worktrees once the API contract exists in `shared/`; a `Plan` agent for large features; an `Explore` agent for wide searches; a research agent for checking library facts in parallel. Do small or tightly coupled work inline.
4. **Use Claude Skills when relevant:** `/code-review` before every PR, `/security-review` for anything touching auth, permissions, file uploads or user input handling, `/run` to verify the app actually works, `dataviz` for dashboard charts, `docx`/`pptx` for thesis documents and defence slides.
5. **Follow the roadmap.** Work through `docs/roadmap.md` in order unless the author says otherwise, and update step status there as work lands.
6. **ADRs start as `Proposed`; only the author accepts or rejects them.** Never set an ADR to `Accepted` (or `Rejected`) unless the author explicitly says so for that ADR. Merging a PR does not accept its ADRs. Don't start implementation that depends on an ADR until it's accepted. Process: [docs/adr/README.md](docs/adr/README.md#review-process).

## Code and dependency rules

The author is **new to React and Node.js**.

- **Keep it simple.** Choose the most straightforward solution. No clever abstractions, no patterns the current feature doesn't need. When introducing a new concept, add a short comment or PR note explaining it.
- **Minimal dependencies** ([ADR-002](docs/adr/002-minimal-dependencies.md)): only add a package when it's necessary, large and well maintained, and listed with its reason in `docs/architecture.md` §3. Prefer Node.js, browser and React built-ins.
- **Own UI components.** No component kits or CSS frameworks. Style with **SCSS**: one `*.module.scss` per component, design tokens as CSS custom properties, Sass `@use`/`@forward` (never `@import`). Rules in `docs/architecture.md` §6 *Styling*.
- Stack: React 19.3 + Vite + SCSS, Node.js 24.21.0 LTS + Express 5, PostgreSQL 18 + Prisma, TypeScript everywhere, npm workspaces (`frontend/`, `backend/`, `shared/`), Docker Compose.

## Commands

- Setup: `npm install`, copy `backend/.env.example` → `backend/.env`, start Docker Desktop, `npm run db:up`.
- Run: `npm run dev:backend` (port 3000) and `npm run dev:frontend` (port 5173, proxies `/api`).
- Before every PR: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, and `npm run test:e2e` when UI or API behaviour changed.
- Database: `npm run db:migrate -w @stubbi/backend -- --name <change>` after editing `schema.prisma`, **then `npm run db:generate -w @stubbi/backend`**: Prisma 7's migrate does not regenerate the client, and a stale client shows up as missing model types. Apply new migrations to the test database too (`DATABASE_URL=…/stubbi_test npm run db:deploy -w @stubbi/backend`).
- Demo: `docker compose -f compose.prod.yaml up --build -d` → http://localhost:8080.
- Never add a dependency without ADR-002's checks; npm install scripts need an `allowScripts` entry in the root `package.json`.
- `npm audit` should report 0 vulnerabilities. Never run `npm audit fix --force` (it downgrades major versions, e.g. Prisma 7 → 6); fix transitive advisories with root `overrides` instead, as documented in `docs/architecture.md` §3.

## Conventions

- Conventional Commits (`feat(tickets): …`, `fix(auth): …`, `docs: …`).
- **No AI attribution** anywhere: no `Co-Authored-By: Claude …` trailer in commit messages, and no "Generated with Claude Code" line in PR descriptions or comments.
- PR title in Conventional Commit style; PR body uses the template in `docs/development-workflow.md`.
- GitHub CLI is at `C:\Program Files\GitHub CLI\gh.exe` (may not be on PATH). If it's unavailable, push the branch and give the author the compare link: `https://github.com/andrE112/stubbi/compare/main...<branch>?expand=1`.
- Platform: Windows 11 dev machine; Docker is available. Keep scripts cross-platform (no bash-only npm scripts).
- **The author works in this same folder**, often with dev servers running. Never `git switch` it away from the branch under test: create other branches in a separate worktree (`git worktree add .claude/worktrees/<name> -b <branch> origin/main`), and never stop the author's dev servers.
