# Stubbi — Roadmap

A step-by-step plan from an empty repository to a finished, documented system ready for the thesis defence. Steps are done in order, and each step ends with one or more merged pull requests. Every feature step follows the [feature workflow](development-workflow.md#4-feature-workflow).

**Who did what.** The author describes each feature, answers the open questions before it is built, accepts or rejects every ADR, tries the result in the running app and decides when a pull request is merged. Code and docs are written with an AI coding assistant (Claude Code) under the rules in [`CLAUDE.md`](../CLAUDE.md). In the steps below, *Agents & skills* says how the assistant was used and *Author* names decisions the author made.

**Status legend:** ⬜ Not started · 🟨 In progress · ✅ Done

## Overview

```mermaid
flowchart TB
    subgraph foundation["Foundation"]
        s0["0. Planning and docs"] --> s1["1. Tech stack and architecture"] --> s2["2. Boilerplate"]
    end
    subgraph core["Core system (MVP)"]
        s3["3. Authentication and authorization"] --> s4["4. Users and categories"] --> s5["5. Core ticket management"] --> s6["6. Comments and attachments"]
    end
    subgraph extended["Extended"]
        s7["7. Notifications"] --> s8["8. Dashboards and reporting"] --> s9["9. SLA and advanced features"]
    end
    subgraph finish["Finish"]
        s10["10. Quality and hardening"] --> s11["11. Demo setup and thesis deliverables"]
    end
    subgraph polish["Polish"]
        s12["12. Visual redesign"]
    end
    s2 --> s3
    s6 --> s7
    s9 --> s10
    s11 --> s12
```

| Step | Name | Outcome | Status |
|---|---|---|---|
| 0 | Planning & docs | Working rules, vision, target architecture, this roadmap | ✅ |
| 1 | Tech stack & architecture | Confirmed stack, ADRs, roles, lifecycle, domain model, API conventions | ✅ |
| 2 | Boilerplate | Running monorepo (frontend + backend + database), CI green | ✅ |
| 3 | Authentication & authorization | Login/logout, tokens, forced password change, role checks | ✅ |
| 4 | Users & categories | Admin manages accounts and categories | ✅ |
| 5 | Core ticket management | Full ticket lifecycle end to end | ✅ |
| 6 | Comments & attachments | Conversation, internal notes, files, activity timeline | ✅ |
| 7 | Notifications | In-app live and email notifications | ✅ |
| 8 | Dashboards & reporting | Role dashboards, KPIs, charts, export | ✅ |
| 9 | SLA & advanced features | Simple SLA plus extras chosen with the author | ✅ |
| 10 | Quality & hardening | E2E suite, security and accessibility review, performance, demo data | ✅ |
| 11 | Demo setup & thesis deliverables | One-command laptop demo, guides, final docs, defence material | ✅ |
| 12 | Visual redesign | A more modern look: tokens, font, sidebar, icons, redesigned pages ([ADR-011](adr/011-visual-redesign.md)) | ✅ |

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

- [x] Author answers the [open questions](vision-and-features.md#9-decisions-log)
- [x] Confirm the tech stack: React 19.3, Node.js 24.21.0 LTS, PostgreSQL, Docker, TypeScript ([ADR-001](adr/001-technology-stack.md))
- [x] Create `docs/adr/` with a template and ADRs 001–008 (status: Proposed)
- [x] Author reviews ADRs 001–008 and accepts or rejects each one: all accepted on 2026-09-18
- [x] Confirm roles (Requester, Support, Admin) and the permissions matrix
- [x] Define the ticket lifecycle: statuses, transitions, who may perform each one
- [x] Define the simple SLA
- [x] Refine the domain model and update the ER diagram
- [x] Write `docs/api-conventions.md`
- [x] Define non-functional requirements
- [x] Verify library versions and compatibility

**Deliverables:** ADRs 001–008, updated vision, architecture, API conventions and roadmap.
**Agents & skills:** a background research agent checked version and compatibility facts while the docs were written inline.

**Author:** answered the seven questions about scope (2026-09-15: admins create the accounts, three roles, one organisation, English only, a simple SLA, no tickets by email, the demo on a laptop), read ADRs 001–008 and accepted them on 2026-09-18.

**Done when:** the author has accepted or rejected every ADR (rejected ones replaced by an accepted alternative), and this step's PR is merged.

---

## Step 2 — Boilerplate

**Goal:** a running, tested, CI-checked skeleton that every feature builds on.

**Starts when:** ADRs 001–005 and 008 are accepted.

- [x] Install Node.js 24.21.0 LTS on the laptop (npm comes with it)
- [x] **Spike:** confirm that Prisma 7's generated client runs under Node.js type stripping; if not, fall back to `tsx` and write an ADR. **Result:** it works (generator options `moduleFormat = "esm"`, `importFileExtension = "ts"`), so no `tsx` and no new ADR
- [x] Root: `package.json` with workspaces, `tsconfig.base.json` (`strict`, `erasableSyntaxOnly`), ESLint + Prettier, `.editorconfig`, `.gitattributes` (LF line endings), `.gitignore`, `.nvmrc`, root scripts (`lint`, `typecheck`, `test`)
- [x] `shared/`: enums (roles, statuses, priorities) and a first Zod schema, imported by both apps
- [x] `backend/`: Express app with `helmet`, JSON parsing, request logger, error handler; config validated from `.env`; Prisma 7 client generated and connected (the first migration comes with the `User` model in Step 3, because Prisma creates no migration for an empty schema); `GET /api/health` that checks the database
- [x] `frontend/`: Vite + React 19.3 + React Router data mode; SCSS set up with `sass` (global styles, design tokens, breakpoints and mixins); first own components (Button, Page layout); app shell with header and navigation; 404 page; home page showing the API health status; Vite proxy for `/api`
- [x] `compose.yaml` with PostgreSQL 18 (and a test database)
- [x] Dockerfiles for backend and frontend (multi-stage) and a first `compose.prod.yaml`
- [x] Tests: backend integration tests (health, 404, invalid/oversized JSON), frontend component and API-client tests, shared schema tests, Playwright smoke tests (18 unit/integration tests + 2 E2E)
- [x] GitHub Actions on every PR, in two parallel jobs: install → format check → lint → typecheck → test (PostgreSQL service) → build; and Playwright E2E (Chromium, migrations, dev servers, report uploaded on failure)
- [x] `.env.example` files and a *Getting started* section in `README.md`
- [x] PR template in `.github/pull_request_template.md`

**Agents & skills:** the first good fit for parallel subagents. After the root workspace and `shared/` are committed, one agent scaffolds `backend/` and another `frontend/` in separate worktrees; the main session does Docker and CI and then integrates. Finish with `/run` to confirm everything boots and `/code-review`.
**Done when:** with `docker compose up` plus the dev servers, the browser shows "API healthy" read through the database; `compose.prod.yaml` also starts the app; CI is green on the PR.
**How it went:** the backend and frontend were built in parallel in separate worktrees, after the root workspace, pinned dependencies and `shared/` were committed. Docker, CI and E2E came next, then both parts were integrated, the app was verified in a browser and in the Docker demo, and `/code-review` was run (4 findings, all fixed).

---

## Step 3 — Authentication & authorization

**Goal:** secure access, where every role sees only what it's allowed to ([ADR-006](adr/006-authentication.md), [ADR-007](adr/007-roles-and-authorization.md)).

**Database**

- [x] Prisma models `User` and `RefreshToken`, first migration
- [x] Seed script: one admin plus a demo user per role, each with a temporary password

**Backend**

- [x] `lib/password.ts`: hash and verify with Argon2id (`node:crypto`), and the password rules (at least 8 characters with an upper-case letter, a lower-case letter, a digit and a special character)
- [x] `lib/tokens.ts`: create and verify access tokens with `jose` (HS256, 10 minutes, issuer and audience), and create, hash, rotate and revoke refresh tokens
- [x] `POST /api/auth/login`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/password`
- [x] Refresh-token rotation with family-wide reuse detection and a 10-second race window; hourly cleanup of expired tokens
- [x] Middleware: `requireAuth`, `requireRole`, `originCheck`, and the `mustChangePassword` gate
- [x] Login rate limiting (`express-rate-limit`) per IP and per email, with equal response times for unknown emails
- [x] `JWT_SECRET` in the validated config, `.env.example` and the Docker demo (plus `APP_ORIGIN` and `LOGIN_RATE_LIMIT`)

**Frontend**

- [x] Access token held in memory in the API client, sent as `Authorization: Bearer`
- [x] Refresh-and-retry on `401` with a single shared refresh call, and a silent refresh when the page loads
- [x] Login page, change-password page (forced on first login, also reachable from the profile), logout
- [x] Protected layout with role-based navigation, and a Forbidden page
- [x] New own components as needed: `TextField`, `PasswordField`, `FormError`

**Tests**

- [x] Unit: password hashing and rules, token creation and verification, rotation and reuse detection
- [x] Integration: every auth endpoint, plus `401`/`403` cases and the forced password change
- [x] Component: login form validation and the protected-route redirect
- [x] End-to-end: log in, forced password change, log out, and a blocked page for the wrong role

**Agents & skills:** backend and frontend in parallel worktrees once the auth schemas are in `shared/`. **`/security-review` is mandatory**, plus `/code-review`.

**Author:** reopened ADR-006 after it had been accepted and replaced the planned server-side sessions with JWT access tokens and rotating refresh tokens; accepted the new version on 2026-10-12.

**Done when:** every seeded role can log in and sees only permitted pages and data, a new user must change their password first, tokens refresh without the user noticing, and the security review has no open high-severity findings.
**How it went:** the security core (password hashing, tokens, rotation) was written first, then the endpoints and the UI were built in parallel. 67 unit, component and integration tests plus 6 end-to-end tests. `/security-review` found two real problems, both fixed with regression tests: the reuse-detection window slid forward on every replay (a stolen refresh token could be replayed forever), and the post-login redirect accepted `//another-site`. Two bugs were also found by running the app: the origin check compared against the backend's own host instead of the browser's address, and a flaky token test.

**Known gap for Step 4:** `requireRole` and the forced-password-change gate are implemented and unit-tested, but no route uses them yet, because the only endpoints so far are health and auth. They must be mounted on the first protected module (users, categories, tickets).

---

## Step 4 — Users & categories

**Goal:** an admin can manage the accounts and categories that tickets depend on.

- [x] Admin user management: list and search, create with a temporary password, edit name/email/role, deactivate/reactivate, set a new temporary password (F-03, F-04)
- [x] Categories: list, create, rename, activate/deactivate (F-05)
- [x] Profile page: view own details, change password
- [x] `AuditLog` entries for admin actions
- [x] Own components needed: Table, Select, Dialog, Pagination (Badge and TextField came in earlier steps)
- [x] Tests for admin-only access, validation and deactivation ending sessions
- [x] The role check and the forced-password-change gate are now applied to real endpoints (the gap left open in Step 3)
- [x] Seeded starter categories: Hardware, Software, Account & access, Network, Other

**Guards against locking everyone out:** an admin cannot change their own role or deactivate their own account, and the last active admin cannot be demoted or deactivated. Changing a role or deactivating an account also ends that user's sessions at once.

**Agents & skills:** backend and frontend in parallel; `/code-review` and `/security-review`.

**Author:** set the rule behind this step: only admins create accounts, there is no sign-up page.

**Done when:** an admin can create Support and Requester accounts and configure categories through the UI.
**How it went:** the data model, shared contract, temporary-password generation and audit helper were written first, then the API and the admin screens were built in parallel. 182 unit, component and integration tests plus 9 end-to-end tests. Two bugs were found and fixed: searching for `%` matched every user, because the database reads it as a wildcard, and category names could repeat with different capitals. The end-to-end suite now also deletes the accounts and categories it creates.

**Not built yet (planned for later):** there is no screen that shows the audit log; entries are only written. Reports in Step 8 can surface them.

---

## Step 5 — Core ticket management

**Goal:** the heart of the system: the full ticket lifecycle for all roles.

- [x] `Ticket`, `TicketEvent` and `Comment` models (comments arrived early: some status changes need a note)
- [x] Create a ticket as a requester, or as Support/Admin on behalf of a requester (F-06)
- [x] Lists: *My tickets* (requester); *All*, *Assigned to me*, *Unassigned* (Support/Admin). Server-side pagination, sorting, filters (status, priority, category, assignee, date) and search by number or title (F-07)
- [x] Ticket detail page and field editing within permissions (F-08)
- [x] Assignment: to self or another Support user, reassign (F-09)
- [x] Status state machine (`ticket-status.ts`) implementing the lifecycle (F-10)
- [x] `TicketEvent` written in the same transaction as every change, shown as history (F-11)
- [x] Table-driven tests for the state machine and `tickets.policy.ts`; E2E test New → Closed

**Agents & skills:** start with a `Plan` agent (largest feature), then parallel backend and frontend subagents against the shared schemas; `/code-review` and `/run` at the end.

**Author:** decided that Support may also see and filter by deactivated categories, which changed a Step 4 rule, and later asked for several assignees per ticket.

**Done when:** a ticket goes New → In Progress → Resolved → Closed through the UI with the correct permissions for each role, covered by an E2E test.

**How it went:** the data model, shared contract, lifecycle table and permission rules were written first; then the API and the ticket screens were built in parallel against the shared schemas. 326 unit, component and integration tests plus 10 end-to-end tests, including the full New → Closed lifecycle across two requesters and Support. Running the app found two problems, both fixed: an error on a page (e.g. a ticket you may not see) replaced the whole app, menu and Log out included, and the assignee picker offered "Unassigned" where the API refuses it. `/code-review` found 8 issues, 7 fixed with regression tests (among them IDs above the 32-bit database limit causing a 500, and a deactivated assignee silently replaced in the picker); the eighth, letting Support filter by a deactivated category, changed a Step 4 rule, so the author decided it: Support may now see deactivated categories (follow-up PR). `/security-review` found no vulnerabilities.

**Note for Step 6:** the ticket detail shows the comment linked to each history entry without checking `isInternal`. Today every such comment is public; once internal notes exist, they must be filtered out for requesters.

---

## Step 6 — Comments & attachments

**Goal:** requesters and Support can communicate and share files on a ticket.

- [x] Public comments and Support-only internal notes (F-12)
- [x] A requester's comment on a *Waiting on Requester* ticket moves it back to *In Progress*
- [x] Attachments on tickets and comments: 10 MB and 5 files per upload, type allow-list checked against the file's first bytes, stored on disk under random names (the `uploads` volume in the demo), download only after a permission check (F-13)
- [x] Activity timeline merging comments and ticket events
- [x] Auto-close a resolved ticket after 7 days (timer job). Confirming and reopening by the requester moved to Step 5
- [x] The `Comment` table already exists from Step 5; this step adds the open comment thread on top of it

**Agents & skills:** `/security-review` (file uploads) and `/code-review`.

**Author:** decided the rules before the build (10 MB and 5 files per upload, comments and files are permanent, *Closed* is final), and afterwards asked for the Markdown editor, mentions, groups and profile statistics (see *Added after Step 6*).

**Done when:** the MVP is complete and a full support conversation with files works end to end.

**How it went:** the author decided the open rules first (10 MB and 5 files per upload, permanent comments and files, no plain comments on Resolved or Closed tickets). The data model, shared contract and permission rules were written first; then the endpoints and the screens were built in parallel. 396 unit, component and integration tests plus 11 end-to-end tests; the new one runs a whole support conversation with files and an internal note. The end-to-end test found a real bug: Express's `sendFile` refuses any path with a folder starting with a dot, so downloads failed when the project lived in such a folder; the backend tests now store their files below a dot folder. `/code-review` found 4 issues, 3 fixed (a Support user who is a ticket's requester didn't hand a waiting ticket back by replying; deleting a ticket during an upload could leave a file behind; docs), and one left as is (uploads are read into memory, at most 50 MB, before the permission check). `/security-review` found no vulnerabilities. Along the way, backend test files now run one at a time, because they share one database and one test briefly switches off every other admin.

The note from Step 5 is done: internal notes, and the files on them, never reach requesters, also not through the history.

**Added after Step 6** (the author's requests, 2026-11-04 to 07): profile statistics (F-22) for every role, with names that open a person's statistics for admins; Step 8's dashboards can reuse its queries and components (`StatTile`, `ColumnChart`). Also: Markdown editor with toolbar and preview, keyboard shortcuts, coloured status badges in the history, several assignees per ticket, @-mentions, pictures shown inside the text with a picture viewer (zoom, previous / next), *Download all* as one ZIP, and groups (F-21): a *Groups* page with join requests, tickets assigned to whole groups, and @-mentions of groups, `@all`, `@Support` and `@Admin`.

---

## Step 7 — Notifications

**Goal:** people learn about changes without refreshing the page.

- [x] `Notification` model and in-app notification centre: unread badge, mark as read (F-14)
- [x] Server-Sent Events stream `/api/notifications/stream`; the frontend reads it with `fetch` ([ADR-009](adr/009-live-updates.md), instead of `EventSource`) and revalidates the current page
- [x] Email notifications via `nodemailer` to Mailpit (added to both Compose files) for: ticket created, assigned, new reply, status changed, resolved (F-15)
- [x] Notification preferences per user (email on/off)
- [x] Notifications triggered by events, so ticket and comment modules stay decoupled
- [x] Notify the people behind a group mention (its current members), `@all` (every participant) and `@Support` / `@Admin` (every participant with that role); read the targets with `parseMentionAddress` from `shared/src/mentions.ts`, never from the name in the text. Notify the members of a group when a ticket is assigned to it
- [x] Notify people @-mentioned in a comment. Mentions are stored as `[@Name](mention:ID)`: notify by the ID, only if that person is a participant who may read the comment (no requester for an internal note), and don't trust the name in the text

**Agents & skills:** `/code-review`; `/run` to watch live updates across two browser sessions.

**Author:** decided who hears about a new ticket, the bell with its own page and the email switch, and chose the `fetch` stream after asking which option was safer (ADR-009).

**Done when:** a Support reply appears live for the requester, and the matching email is visible in Mailpit.

**How it went:** the author decided the open points first: every Support user hears about a new ticket in the app only (the requester gets a confirmation email), a bell with a panel plus a *Notifications* page, one email switch that starts switched on, and, after asking which was safer, the `fetch` stream instead of `EventSource` with a stream ticket ([ADR-009](adr/009-live-updates.md)). Built in one piece, not in parallel, since the event bus, the rules about who is told and the stream depend on each other. 695 unit, component and integration tests and 22 end-to-end tests; the new ones read the emails back from Mailpit and watch a reply arrive in a second browser window. `/code-review` found 10 issues, 8 fixed: the most serious was that writing to a stream the server had just ended would have stopped the whole backend; also that streams in background tabs would have used up the browser's six connections, and that every ticket change reloaded every Support user's page. Two are left as they are: a live update that takes away the right to comment also takes away the comment form (noted in the feature's decisions), and a background reload that fails shows the error page, as a failed reload by hand would. `/security-review` found one gap, fixed: someone demoted to requester while still assigned would have kept getting notifications about a ticket they can no longer open. Along the way a picture test that failed now and then was made to wait for its picture.

---

## Step 8 — Dashboards & reporting

**Goal:** an overview and insight for each role.

- [x] Requester dashboard: open tickets, recent updates
- [x] Support dashboard: assigned to me, unassigned, oldest open tickets
- [x] Admin dashboard: tickets by status, priority and category; workload per Support user (F-16). Created vs. resolved over time and the average first-response and resolution time are on the admin's *Reports* page
- [x] Date range filters and CSV export (F-17)
- [x] Own chart components (a bar list in HTML and CSS, a line chart in SVG); database indexes and aggregate queries for reports

**Agents & skills:** the `dataviz` skill for chart design; `/code-review`.

**Author:** decided that the home page becomes the dashboard, that admins get a separate *Reports* page, how the date range is chosen and what the CSV export contains.

**Done when:** each role lands on a dashboard with correct, tested figures.

**How it went:** the author decided four points first: the home page becomes the dashboard, admins get a separate *Reports* page, the range is chosen with presets or two dates, and the CSV export holds the range's tickets. The dashboards of requesters and Support needed no new endpoint: they are ticket lists with a filter. The charts follow the `dataviz` skill (a bar list with printed numbers, a line chart with legend, tooltip and table; the two line colours were checked with its palette validator in both themes). 744 unit, component and integration tests and 24 end-to-end tests; the new ones walk each role onto its dashboard and export a CSV whose ticket title has a comma and quotes. `/code-review` found 9 issues, all fixed: "Show all 7" opened a list with more than 7 tickets (the ticket list got an *Active* status choice), a failing overview broke the whole landing page, the ever-growing closed total flattened the other status bars, "the last 12 months" began with half a month, a tap on the line chart showed the wrong day, and tickets assigned only to deactivated accounts showed up nowhere. `/security-review` found nothing; the export already defused text a spreadsheet would run as a formula. Along the way the success badge's green was darkened slightly to reach 4.5:1 on its tint.

---

## Step 9 — SLA & advanced features

**Goal:** the confirmed simple SLA, plus extras chosen with the author based on remaining time.

**Confirmed: simple SLA (F-18)**

- [x] `SlaTarget` model seeded with the default targets (by the migration); admin page to edit them
- [x] Calculate `responseDueAt` and `resolutionDueAt` on creation and priority change; record `firstRespondedAt`
- [x] *Overdue* badges on lists and detail, plus an *overdue* filter
- [x] SLA compliance figures: an *Overdue* tile on the dashboard of Support and Admin, and *first response* / *resolved on time* on the *Reports* page

**How the SLA went** (2026-11-15): §6 of the vision already fixed the targets, the 24/7 clock and *no escalation*; the author decided the four open points: the first response is the first public reply by Support or Admin, a priority change counts the new deadlines from the creation, target edits apply to new tickets only, and requesters don't see deadlines. Built on top of Step 8's branch, since the compliance figures go into its reports. 780 unit, component and integration tests and 25 end-to-end tests; the new ones cover the targets page, a ticket's deadlines for Support and none for the requester, and (in the API tests, which can move a ticket into the past) every overdue case. `/code-review` found 6 issues, all fixed: the end-to-end test would have reset the author's own targets in the development database, a priority change at the same moment as a first reply could overwrite a deadline already met, a failing *Overdue* count could break the whole dashboard, and three smaller ones in the wording. `/security-review` found nothing.

**Candidates** (each needs the author's go-ahead and its own spec and PR):

- ~~Knowledge base / FAQ for self-help (F-19)~~: done (2026-11-15), see below
- ~~Dark mode (F-20)~~: done early on the author's request (2026-11-07): a sun/moon button in the header, following the computer until clicked, kept in the browser
- Canned responses for Support
- Ticket tags; linking related tickets
- ~~Full-text search (PostgreSQL `tsvector`)~~: done with the knowledge base (2026-11-15)
- ~~Satisfaction rating after resolution~~: done (2026-11-15), see below
- ~~Two-factor authentication (TOTP)~~: done (2026-11-20), [ADR-010](adr/010-two-factor-login.md), see below
- ~~Support teams / queues~~: done (2026-11-15), see below

**Chosen: knowledge base and full-text search (F-19)**

- [x] `Article` model (title, Markdown text, category, draft/published, public/internal); `/api/articles` with the permission rules (Support and Admin write, admins delete)
- [x] Full-text search with PostgreSQL (`tsvector`, English word stems, GIN indexes): articles by title and text; tickets by title, description and comments (internal notes for Support and Admin only), best match first
- [x] *Help* page with search, article page, editor for new and existing articles
- [x] Suggested articles on the New ticket form while the title is typed
- [x] *Link a help article* in the comment editor (public replies: public articles only)

**How it went** (2026-11-15): the author chose the six open points: Support and Admin both write, articles can be public or internal, English language rules, suggestions on the New ticket form plus a link in replies, articles grouped by the ticket categories, and the ticket search covering title, description and comments. No new package: PostgreSQL's own full-text search with hand-written GIN expression indexes (checked that Prisma's migrations leave them alone). Built on top of the SLA branch. 821 unit, component and integration tests and 26 end-to-end tests. The end-to-end test showed that suggestions found nothing for a real title, because every word had to be in the article; suggestions now need only some of the words. `/code-review` found 4 issues, all fixed: a search could never be sorted by *Created*, the ticket search did the work for every ticket and returned an unbounded list of IDs (now limited to the requester's own tickets and the 1,000 best matches; words under 3 letters match whole), a link could land in the wrong place if the text changed while the article search was open, and the test clean-up would have deleted real articles a test account had edited. `/security-review` found nothing.

**Chosen: two-factor login (F-25)**

- [x] [ADR-010](adr/010-two-factor-login.md) proposed, the four open points answered and the ADR accepted by the author (2026-11-20)
- [x] TOTP with `node:crypto`, encrypted secrets, recovery codes, the two-step login and the forced setup for Support and Admin
- [x] Setup page with QR code and key, the code step on the login page, the profile section, the admin reset on the *Users* page
- [x] Demo staff accounts with the documented key; end-to-end tests with codes

**How it went** (2026-11-20): the author answered the four open points (Support and Admin must use it, requesters may; QR code plus key; recovery codes and an admin reset both) and accepted the ADR. TOTP is written with Node's own `crypto` and checked against the RFC 6238 test values; the secrets are encrypted with AES-256-GCM under a new setting, `TOTP_ENCRYPTION_KEY`. One new package, `qrcode-generator` (MIT, no dependencies), loaded only on the setup page. 879 unit, component and integration tests and 31 end-to-end tests. The end-to-end tests had to change the most: a code works only once, so every test now makes staff accounts of its own, and only the global setup logs the demo admin in. They also found a bug: after switching two-factor login on, the setup page reloaded itself and sent the person to the profile before they saw their recovery codes. `/code-review` found 4 issues, all fixed: the page the person wanted was lost through the forced setup, a challenge that was over kept its cookie, the QR library was in every page load, and a test mock was untyped. One more point is for the merge: existing `backend/.env` files need the new key. `/security-review` found nothing.

**Chosen: team queues (F-24)**

- [x] A category's team (`Category.teamId`); new tickets in it are assigned to that team
- [x] *My teams' queue* in the ticket list (`assignee=queue`), *Take it* there and on the ticket page (`POST /api/tickets/:id/take`)
- [x] Starting work assigns the starter whenever no person is assigned
- [x] Queue sizes on the *Groups* page; a queue tile and short list on the dashboard

**How it went** (2026-11-15): the author chose the four points: the groups are the teams, routing by category, a queue view with *Take it*, and Support still sees every ticket. I chose three smaller points myself, named in the PR for the author to change: routing happens only when a ticket is created, notifications stay as they were, and the menu keeps the name *Groups*. Starting work now assigns the starter whenever no person is assigned, so a started ticket leaves the queue. No new package; one new column (`Category.teamId`). 846 unit, component and integration tests and 28 end-to-end tests. The end-to-end test first failed because accounts left over from earlier runs had the same name, so it added the wrong person to the team; test accounts now get a name of their own. `/code-review` found 5 issues; 4 were fixed: a team without members would have hidden its tickets, the queue's sort stuck to the other tabs, equally urgent tickets showed newest first instead of longest waiting first, and the queue rule was written in two places. The fifth, that a ticket in my teams' queue also counts under *Assigned to me* (that view has always counted group tickets), is left for the author to decide. `/security-review` found nothing.

**Chosen: satisfaction rating (F-23)**

- [x] The ticket columns `rating`, `ratingComment`, `ratedAt` and the history type `RATED`; `POST /api/tickets/:id/rating` with the rule in `canRate()`
- [x] The star form and the given rating on the ticket page; the history entry
- [x] *Satisfaction* on the *Reports* page, the rating in the CSV export, the average in the profile statistics

**How it went** (2026-11-15): the author chose 1–5 stars, once, offered on a resolved ticket and for 14 days after it was closed as solved, and visible to the team, in the reports and in the profile statistics. No new package: the stars are radio buttons styled as stars, so the keyboard and screen readers work without extra code. The rating lives in three ticket columns rather than a table of its own, since a ticket has at most one; the database also checks the 1 to 5 range. Built on top of the knowledge base branch. 833 unit, component and integration tests and 27 end-to-end tests. The end-to-end test found that the hidden radio button sat right under the star's centre and caught the click; it now sits in the corner. `/code-review` found 3 small issues, all fixed: the ratings query ran after the report's other queries instead of with them, an error message repeated the 14 days instead of using the setting, and the new feature row was out of order. `/security-review` found nothing.

---

## Step 10 — Quality & hardening

**Goal:** confidence that the system is correct, secure, accessible and fast enough.

- [x] Playwright E2E suite covering the main scenarios for every role (2026-11-22): every feature F-01 to F-25 has at least one journey; added were a question to the requester and a reopened solution, closing as a duplicate, and the ticket list's search, filters, sorting and paging (34 end-to-end tests)
- [x] Close gaps in test coverage (2026-11-22): `npm run test:coverage` with `@vitest/coverage-v8`; backend 96 % of lines, frontend 94 %, shared 90 %. New tests for the SLA rules, article previews and rating summaries in `shared`, the recovery codes (which now save their file the same way as attachments), the password field, and the change-password page's server error and success
- [x] Full `/security-review` pass, OWASP Top 10 checklist, `npm audit` (2026-11-22): access control, injection, crypto and logging were fine; fixed were the demo and development ports open to the network with public example secrets (now `127.0.0.1` only), a login limit that was one counter for everybody behind nginx and also counted successful logins, staff rating their own tickets, and `npm audit` missing from CI
- [x] Content-Security-Policy and security headers for the app in the demo (nginx, `docker/security-headers.conf`), checked with the whole end-to-end suite against the demo build: no violations (2026-11-20)
- [x] Accessibility pass: keyboard navigation, focus, contrast, labels (WCAG 2.1 AA target). Reviewed against the code and fixed (2026-11-22): stronger field borders, a title per page, focus moves to the first field with an error, always-present live regions, and a few names and heading levels.
- [x] Performance: indexes for list filters, check query counts, 10,000-ticket test data meets the 500 ms target. Every list and detail stays under 500 ms with 10,000 tickets (list and detail 4–12 ms, the slowest search 101 ms); the search, statistics, reports and Assignees sort were made 2–5 times faster, and two indexes were added (architecture.md *Performance*, 2026-11-22)
- [x] Realistic demo data seed for the defence: `npm run db:seed:demo -w @stubbi/backend` loads a made-up company (25 people, 3 teams, 120 tickets from the last 90 days in every status, 15 articles) with dates counted back from today, and refuses to replace existing data without `--reset` (2026-11-22)
- [x] `/simplify` pass on the most complex modules (2026-11-22): the six largest (`tickets.service.ts`, `notifications.events.ts`, `groups.service.ts`, `two-factor.service.ts`, the ticket list page and the Markdown editor) were reviewed for reuse, simplification, efficiency and rules in the wrong place. Repeated steps became small helpers, notifications use the tickets policy's visibility rules, the rule that a requester's reply ends *Waiting on requester* moved into `ticket-status.ts`, the filter form resets itself with a `key`, and mentioned groups are read in one query. No behaviour changed

**Agents & skills:** security, accessibility and performance reviews run as parallel subagents, because they are independent.

---

## Step 11 — Demo setup & thesis deliverables

**Goal:** a reliable laptop demo and everything the thesis needs ([ADR-008](adr/008-docker-deployment.md)).

- [x] Final `compose.prod.yaml`: one command builds and starts the full app with migrations and demo data (2026-11-23: the backend loads the demo company on its first start, `db:seed:demo --if-empty`)
- [x] Offline check: the demo works with the network disabled (2026-11-23: `docker/offline-check.yaml` starts it without a way to the internet; it starts from empty volumes, loads the demo data, and the browser loads nothing from other sites)
- [x] Backup and restore scripts for the database and uploads (2026-11-23: `npm run demo:backup` and `npm run demo:restore -- <folder>`, plain Node.js around `docker compose`)
- [x] `docs/user-guide.md` (per role) and `docs/operations-guide.md` (install, start, reset demo data, back up) (2026-11-27)
- [x] Final pass over architecture docs, ADRs and diagrams so they match the code (2026-11-30: 32 mismatches fixed in architecture.md, api-conventions.md, vision-and-features.md, five ADRs and the README)
- [x] Thesis support (2026-11-30)

**Done when:** a fresh laptop with Docker runs the demo script without issues, and the docs describe the system as built.

---

## Step 12 — Visual redesign

**Goal:** Stubbi looks modern and consistent, in both themes and at phone width, without changing what the pages do apart from the three behaviour changes the author chose ([ADR-011](adr/011-visual-redesign.md), [approved mockup](design/redesign-mockup.html)). ADR-011 accepted 2026-11-30.

- [x] Design tokens (indigo accent, slate neutrals, radii, shadows, type scale) and the Inter font, bundled (2026-11-30: every text colour's contrast computed in both themes; the status colours per ticket status come with the badges)
- [x] App shell: sidebar with icons and the active-ticket count, top bar with the avatar menu, phone navigation; own `Icon` component (2026-11-30: also `Avatar` and the *System / Light / Dark* theme choice in the account menu; below 1024 px the sidebar is a drawer)
- [x] Shared components: buttons, badges with a dot and a fixed colour per status, priority arrows, stat tiles, file drop zone, avatars (2026-11-30: the avatars came with the app shell; *In progress* got its own violet; the dashboard's tiles show an icon and a small label instead of an orange fill)
- [x] Dashboard and ticket list: new tiles and rows; filters that apply at once; relative times in lists (2026-11-30: the Category column stays a column, so the list can still be sorted by it)
- [x] Ticket page: two columns, timeline, deadlines panel, *Close as…* in a menu (2026-11-30: the deadlines stay in the details box, each running one with a bar of the time used; *Delete* went into the menu too)
- [x] Login page with the brand panel (2026-11-30: the headline and the one line the author chose, three ticket stubs; the app's header is left out on the login page, the sun/moon button sits in the form's corner)
- [x] Contrast checked in both themes, end-to-end tests green, user guide and architecture docs updated (2026-11-30: every new colour pair computed, the ratios are in `_tokens.scss` and the components' styles; 34 end-to-end tests green; vision, user guide, architecture and README describe the new look)

- [x] Follow-up after the author's review (2026-12-01): the dashboard's cards stack in columns without gaps; the ticket page's assignees moved from the side column to a bar under the title (*Assign to me*, one *+ Add* for people and groups), chosen from four placements; *New ticket* in the sidebar got a gradient with a glow (chosen from four designs); the light theme's backgrounds became a soft lavender grey instead of white (chosen from four palettes, contrast computed again); on a smaller screen the ticket list folds columns into a line under the title and becomes cards on a phone, instead of scrolling sideways (chosen from four ideas); a soft tint at the top of the window in both themes (chosen from four gradients and tuned with the author); the long lists (tickets, notifications, help, users) grow while scrolling instead of *Previous* / *Next*, with a *Load more* button for keyboard users; seven colour themes to choose from in the account menu (F-26, chosen by the author from coolors.co and colorhunt.co palettes, contrast checked in both modes)
- [x] Polish (2026-12-01): buttons shrink a little while pressed and spring back (`press` mixin, off for reduced motion); room below *Add comment*; the Reports range buttons, dates and *Show* on one line at one height; the users list highlights the row under the pointer
- [x] Users page (F-27, 2026-12-01): a slim list with avatars and a panel that slides in with the details and actions; who is online and when someone was last active; *End all sessions* for another person
- [x] Colour picker (2026-12-01): the seven themes as round striped swatches on one line in the account menu (chosen from four designs), the menu scrolls on a very short screen; *Blue Serenity* is the default
- [x] Passwords by emailed link ([ADR-012](adr/012-password-links-by-email.md), accepted 2026-12-01): new accounts and an admin's reset email a one-time link (the admin never sees a password); *Forgot your password?* on the login page (the old password keeps working until the new one is set); two-factor login is never touched
- [x] SLA per category ([ADR-013](adr/013-sla-per-category.md), accepted 2026-12-01): a category can have its own table of response and resolution times per priority (edited on the *SLA* page, *Own SLA* on the *Categories* page); a category change works the deadlines out again; the demo gives *Security*, *Account & access* and *Hardware* their own times

**Done when:** every page uses the new look in both themes and at phone width, the accessibility checks still pass, and the docs describe the new layout.
