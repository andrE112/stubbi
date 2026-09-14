# Stubbi — Roadmap

A step-by-step plan from an empty repository to a deployed, documented system ready for the thesis defence. Steps are done in order, and each step ends with one or more merged pull requests. Every feature step follows the [feature workflow](development-workflow.md#4-feature-workflow).

**Status legend:** ⬜ Not started · 🟨 In progress · ✅ Done

## Overview

```mermaid
flowchart TB
    subgraph foundation["Foundation"]
        s0["0. Planning and docs"] --> s1["1. Tech stack and architecture skeleton"] --> s2["2. Boilerplate"]
    end
    subgraph core["Core system (MVP)"]
        s3["3. Authentication and authorization"] --> s4["4. Users, teams, categories"] --> s5["5. Core ticket management"] --> s6["6. Comments and attachments"]
    end
    subgraph extended["Extended"]
        s7["7. Notifications"] --> s8["8. Dashboards and reporting"] --> s9["9. Advanced features"]
    end
    subgraph finish["Finish"]
        s10["10. Quality and hardening"] --> s11["11. Deployment and thesis deliverables"]
    end
    s2 --> s3
    s6 --> s7
    s9 --> s10
```

| Step | Name | Outcome | Status |
|---|---|---|---|
| 0 | Planning & docs | Working rules, vision, target architecture, this roadmap | ✅ |
| 1 | Tech stack & architecture skeleton | Confirmed stack, ADRs, roles, lifecycle, domain model, API conventions | ⬜ |
| 2 | Boilerplate | Running monorepo (web + api + db), CI green | ⬜ |
| 3 | Authentication & authorization | Login/logout/refresh, RBAC, protected routes | ⬜ |
| 4 | Users, teams, categories | Admin can set up the organisation | ⬜ |
| 5 | Core ticket management | Full ticket lifecycle end to end | ⬜ |
| 6 | Comments & attachments | Conversation, internal notes, files, activity timeline | ⬜ |
| 7 | Notifications | In-app realtime and email notifications | ⬜ |
| 8 | Dashboards & reporting | Role dashboards, KPIs, charts, export | ⬜ |
| 9 | Advanced features | Extras chosen with the author (SLA, search, KB, i18n, …) | ⬜ |
| 10 | Quality & hardening | E2E suite, security and accessibility review, performance | ⬜ |
| 11 | Deployment & thesis deliverables | Deployed app, user/admin guides, final docs, defence material | ⬜ |

**MVP = Steps 0–6.** After Step 6 the system meets the thesis abstract: tickets can be created, assigned, tracked and resolved with role-based access.

---

## Step 0 — Planning & docs

**Goal:** agree on how we work and what we build before writing code.

- [x] `CLAUDE.md` with mandatory working rules
- [x] `docs/vision-and-features.md`: idea, roles, lifecycle, feature catalogue, open questions
- [x] `docs/architecture.md`: target architecture with diagrams
- [x] `docs/roadmap.md`: this plan
- [x] `docs/development-workflow.md`: branching, PRs, Definition of Done, agents and skills
- [x] `main` branch published on GitHub; GitHub CLI installed
- [x] Plan merged into `main` through a pull request

**Agents & skills:** none. This is a small, tightly coupled writing task, done inline.
**Done when:** the plan is on `main`. Answering the open questions is the first task of Step 1.

---

## Step 1 — Technology stack & architecture skeleton

**Goal:** lock in the decisions everything else depends on.

- [ ] Author answers the [open questions](vision-and-features.md#8-open-questions-for-the-author)
- [ ] Confirm or adjust the [proposed tech stack](architecture.md#3-technology-stack-proposed)
- [ ] Create `docs/adr/` with a template and ADRs 001–005
- [ ] Confirm roles and the permissions matrix
- [ ] Confirm the ticket lifecycle: statuses, transitions, who may perform each one
- [ ] Refine the domain model (entities, fields, relations) and update the ER diagram
- [ ] Write `docs/api-conventions.md`: resource naming, `/api/v1`, pagination, filtering, error format, status codes
- [ ] Define non-functional requirements: security, performance targets, supported browsers, accessibility target (WCAG 2.1 AA), UI language(s)
- [ ] Install local prerequisites: Node.js LTS and pnpm (via Corepack)

**Deliverables:** ADRs, updated architecture and vision docs, API conventions.
**Agents & skills:** mostly a discussion with the author, done inline. Optionally a `Plan` agent to challenge the architecture for weak spots.
**Done when:** the author has approved the ADRs, and no *proposed* markers remain for stack, roles or lifecycle.

---

## Step 2 — Boilerplate

**Goal:** a running, tested, CI-checked skeleton that every feature builds on.

- [ ] Root: pnpm workspace, `tsconfig.base.json`, ESLint, Prettier, `.editorconfig`, `.gitattributes` (LF), `.gitignore`, Node version pin
- [ ] `packages/shared`: enums (`Role`, `TicketStatus`, `TicketPriority`) and a first Zod schema, consumed by both apps
- [ ] `apps/api`: NestJS app, validated config, Prisma with initial schema and migration, `GET /api/v1/health` (checks DB), Swagger at `/api/docs`, global exception filter, structured logging, helmet and CORS
- [ ] `apps/web`: React + Vite + TS, router, Tailwind + shadcn/ui, TanStack Query, API client, layout shell (header, sidebar), 404 page, page showing API health
- [ ] `docker-compose.yml` for PostgreSQL and Mailpit; multi-stage Dockerfiles for api and web
- [ ] Test setup: backend unit + integration (test DB), frontend component tests, Playwright with one smoke test
- [ ] GitHub Actions: install → lint → typecheck → test → build on every PR
- [ ] `.env.example` files and a *Getting started* section in `README.md`
- [ ] PR template in `.github/pull_request_template.md`

**Agents & skills:** the first good fit for parallel subagents. After the root workspace and `packages/shared` are committed, one agent scaffolds `apps/api` and another `apps/web` in separate worktrees, while the main session does Docker and CI and then integrates. Use `/run` to confirm everything boots and `/code-review` before the PR.
**Done when:** after `docker compose up` and `pnpm dev`, the web page shows "API healthy" read through the database, and CI is green on the PR.

---

## Step 3 — Authentication & authorization

**Goal:** secure access, with every role seeing only what it's allowed to.

- [ ] Prisma models `User` and `Session`; seed script with an initial admin and one demo user per role
- [ ] argon2 password hashing and a password policy
- [ ] `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`
- [ ] Short-lived JWT access token, rotating refresh token in httpOnly cookie, reuse detection
- [ ] Global `JwtAuthGuard` + `@Public()`, `RolesGuard` + `@Roles()`, policy helpers for resource checks
- [ ] Rate limiting and lockout on auth endpoints
- [ ] Web: login page, auth provider (silent refresh on load and on 401), `RequireAuth` / `RequireRole` routes, role-based navigation, logout, Forbidden page
- [ ] Password reset by email (F-03), plus self-registration if the author decides so
- [ ] Tests: auth service and guards (unit), login/refresh/logout and 401/403 cases (integration), login flow (E2E)

**Docs:** architecture §8, permissions matrix, ADR 004.
**Agents & skills:** backend and frontend in parallel after the auth contract is in `packages/shared`. **`/security-review` is mandatory**, plus `/code-review`.
**Done when:** every seeded role can log in and sees only permitted routes and data, and the security review has no open high-severity findings.

---

## Step 4 — Users, teams, categories

**Goal:** an admin can set up the organisation that tickets depend on.

- [ ] Admin user management: list and search, create, edit role, deactivate, trigger password reset (F-04)
- [ ] Teams: CRUD and membership management (F-05)
- [ ] Categories: CRUD, activate/deactivate (F-05)
- [ ] Profile page: edit name, change password
- [ ] Audit log entries for admin actions
- [ ] Tests for admin-only access and validation

**Agents & skills:** backend and frontend in parallel; `/code-review`.
**Done when:** an admin can create agents, put them in teams and configure categories through the UI.

---

## Step 5 — Core ticket management

**Goal:** the heart of the system: the full ticket lifecycle for all roles.

- [ ] `Ticket` and `TicketEvent` models with a sequential ticket number
- [ ] Create a ticket as a requester, or as an agent on behalf of a requester (F-06)
- [ ] Lists: *My tickets* (requester); *Assigned to me*, *Team queue*, *Unassigned* (agent); *All tickets* (admin). Server-side pagination, sorting, filters (status, priority, category, team, assignee, date) and search by number/title (F-07)
- [ ] Ticket detail page and field editing within permissions (F-08)
- [ ] Assignment: self-assign, assign to agent or team, reassign (F-09)
- [ ] Status state machine in the service layer (F-10)
- [ ] Transactional `TicketEvent` for every change, shown as history (F-11)
- [ ] Table-driven tests for the state machine and permissions; E2E test for New → Closed

**Agents & skills:** start with a `Plan` agent (largest feature), then parallel backend and frontend subagents against the shared contract. Finish with `/code-review` and `/run`.
**Done when:** a ticket goes New → Open → In Progress → Resolved → Closed through the UI, with the correct permissions for each role, covered by an E2E test.

---

## Step 6 — Comments & attachments

**Goal:** requesters and agents can communicate and share files on a ticket.

- [ ] Public comments and agent-only internal notes (F-12)
- [ ] Replying on a *Waiting on Requester* ticket moves it back to *In Progress*
- [ ] Attachments on tickets and comments: size and type validation, storage abstraction (local disk, S3-compatible later), authorised download (F-13)
- [ ] Activity timeline merging comments and ticket events
- [ ] Requester confirms or reopens a resolved ticket; auto-close after N days (scheduled job)

**Agents & skills:** `/security-review` (file uploads) and `/code-review`.
**Done when:** the MVP is complete, and a full support conversation with files works end to end.

---

## Step 7 — Notifications

**Goal:** people learn about changes without refreshing the page.

- [ ] `Notification` model and in-app notification centre: unread badge, mark as read (F-14)
- [ ] Authenticated WebSocket with per-user rooms; live refresh of ticket lists and detail
- [ ] Email notifications via SMTP (Mailpit locally) for: ticket created, assigned, new reply, status changed, resolved (F-15)
- [ ] Notification preferences per user
- [ ] Notifications are triggered by domain events, so ticket and comment modules stay decoupled

**Agents & skills:** `/code-review`; `/run` to watch realtime updates across two browser sessions.
**Done when:** an agent's reply shows up live for the requester, and the matching email arrives in Mailpit.

---

## Step 8 — Dashboards & reporting

**Goal:** an overview and insight for each role.

- [ ] Requester dashboard: open tickets, recent updates
- [ ] Agent dashboard: my queue, unassigned in my teams, stale tickets
- [ ] Admin dashboard: tickets by status/priority/category, created vs. resolved over time, average first-response and resolution time, agent workload (F-16)
- [ ] Date range filters and CSV export (F-17)
- [ ] Database indexes and aggregate queries for reports

**Agents & skills:** the `dataviz` skill for chart design; `/code-review`.
**Done when:** each role lands on a dashboard with correct, tested figures.

---

## Step 9 — Advanced features

**Goal:** features that make the thesis stand out, chosen together with the author based on remaining time.

Candidates:

- SLA policies: response and resolution deadlines, breach warnings, escalation (F-18)
- Full-text search (PostgreSQL `tsvector`)
- Knowledge base / FAQ for self-help (F-19)
- Internationalisation and dark mode (F-20)
- Canned responses, tags, linking or merging related tickets
- Email-to-ticket ingestion
- Satisfaction rating after resolution
- Two-factor authentication (TOTP)

Each chosen feature gets its own spec, branch and PR, following the feature workflow.

---

## Step 10 — Quality & hardening

**Goal:** confidence that the system is correct, secure, accessible and fast enough.

- [ ] Playwright E2E suite covering the main scenarios for every role
- [ ] Close gaps in test coverage
- [ ] Full `/security-review` pass, OWASP Top 10 checklist, dependency audit
- [ ] Accessibility pass: keyboard navigation, contrast, labels (WCAG 2.1 AA target)
- [ ] Performance: indexes for list filters, N+1 query checks, frontend bundle size
- [ ] Realistic demo data generator for the defence
- [ ] `/simplify` pass on the most complex modules

**Agents & skills:** reviews can run as parallel subagents (security, accessibility, performance) because they are independent.

---

## Step 11 — Deployment & thesis deliverables

**Goal:** a live system and everything the thesis needs.

- [ ] Production Docker configuration, secrets handling, migrations on deploy, database backups
- [ ] Deployment with HTTPS to a hosting target chosen with the author
- [ ] `docs/user-guide.md` (per role) and `docs/operations-guide.md` (install, configure, back up)
- [ ] Final pass over architecture docs, diagrams and the OpenAPI reference
- [ ] Thesis support: map docs to thesis chapters, screenshots, demo script, defence slides (`pptx` skill), thesis document (`docx` skill) if needed

**Done when:** the deployed app runs the demo script without issues, and the docs describe the system as built.
