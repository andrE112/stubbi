# Stubbi — Architecture

> **Status: decided in Step 1.** All [ADRs](adr/README.md) were accepted by the author on 2026-09-18; each one explains the reasoning behind its decision. From Step 2 on, this document must describe the code as it actually is.

## 1. Architectural style

- **Client–server web app.** A single-page application (SPA) built with React talks to a JSON REST API built with Express. Server-Sent Events push live updates from the server to the browser.
- **Modular monolith** ([ADR-004](adr/004-modular-monolith.md)). The backend is one application, split into feature modules (auth, users, tickets, …). Each module has only two layers: *routes* (HTTP) and *service* (business rules + Prisma).
- **Monorepo with a shared contract** ([ADR-003](adr/003-monorepo-structure.md)). `frontend/`, `backend/` and `shared/` live in one repository. `shared/` holds the Zod schemas and enums both sides use.
- **Same origin.** The browser only ever talks to one address: Vite (development) or nginx (demo) serves the app and forwards `/api` to the backend. This keeps cookie authentication simple and removes the need for CORS.
- **Simplicity first** ([ADR-002](adr/002-minimal-dependencies.md)). Built-ins before libraries, own UI components, few and well-maintained packages.

## 2. System context

```mermaid
flowchart LR
    requester([Requester])
    support([Support])
    admin([Admin])

    subgraph laptop["Stubbi on the laptop (Docker Compose)"]
        frontend["frontend<br/>nginx serving the React app"]
        backend["backend<br/>Node.js + Express API"]
        db[("PostgreSQL 18")]
        uploads[("uploads volume<br/>attachments")]
        mailpit["Mailpit<br/>captures sent emails"]
    end

    requester --> frontend
    support --> frontend
    admin --> frontend
    frontend -->|"/api: JSON + Server-Sent Events"| backend
    backend -->|"Prisma"| db
    backend --> uploads
    backend -->|"SMTP"| mailpit
```

## 3. Technology stack

See [ADR-001](adr/001-technology-stack.md).

| Layer | Technology |
|---|---|
| Language | TypeScript 5.9 (strict, erasable syntax only) |
| Frontend | React 19.3, Vite 8, React Router 8 (data mode), SCSS Modules (Dart Sass) |
| Shared | Zod 4 |
| Backend | Node.js 24.21.0 LTS (runs `.ts` directly), Express 5 |
| Database | PostgreSQL 18, Prisma 7 |
| Testing | Vitest, React Testing Library, Playwright |
| Tooling | npm workspaces, ESLint, Prettier, Docker Compose, GitHub Actions |

**Assets that are not npm packages:** the font **Inter** 4.1 ([ADR-011](adr/011-visual-redesign.md)), copied from the official release ([github.com/rsms/inter](https://github.com/rsms/inter)) into `frontend/src/assets/fonts/`: `InterVariable.woff2` (352 KB, every weight in one file), `InterVariable-Italic.woff2` (388 KB) and `LICENSE.txt` (SIL Open Font License 1.1, which allows bundling it with an app). To update it, replace the two files with those of a newer release.

### Dependency table

Every package in the project must appear here with its reason ([ADR-002](adr/002-minimal-dependencies.md)). *Step* is the project step that introduced it; the docs and code comments use the same numbers: 0 planning, 1 stack and architecture, 2 boilerplate, 3 authentication, 4 users and categories, 5 tickets, 6 comments and attachments, 7 notifications, 8 dashboards and reports, 9 SLA and extras, 10 quality, 11 demo, 12 visual redesign.

**Runtime dependencies**

| Workspace | Package | Why it's needed | Step |
|---|---|---|---|
| frontend | `react`, `react-dom` | UI library chosen by the author | 2 |
| frontend | `react-router` | URL routing, plus loaders/actions that load data and handle form submissions | 2 |
| frontend | `react-markdown`, `remark-gfm` | Shows comments and descriptions written in Markdown as formatted text. Chosen by the author over marked + DOMPurify, markdown-it and markdown-to-jsx (2026-11-04): it builds React elements and never inserts raw HTML, so user text can't run as code. remark-gfm adds task lists. Together about 95 small packages from the unified/remark project | 6 |
| frontend | `qrcode-generator` | Draws the QR code an authenticator app scans when two-factor login is set up ([ADR-010](adr/010-two-factor-login.md)). Only the module grid comes from it; `QrCode.tsx` draws it as one SVG path, so no HTML from a package reaches the page. MIT, no dependencies of its own, no install scripts, about 9 million downloads a week | 9 |
| frontend | `fflate` | Packs a ticket's or comment's files into one ZIP for *Download all*, in the browser, so the server needs no new endpoint. Chosen by the author over a server-side ZIP (`archiver`, about 40 packages) and separate downloads (2026-11-05). No dependencies of its own, no install scripts, MIT, widely used | 6 |
| shared, backend, frontend | `zod` | Validation schemas and types used by both frontend and backend; the backend also validates its configuration; the frontend switches off its `new Function` probe for the Content-Security-Policy (same version as shared) | 2 |
| backend | `express` | HTTP server framework | 2 |
| backend | `@prisma/client`, `@prisma/adapter-pg`, `pg` | Prisma 7 query client and its PostgreSQL driver | 2 |
| backend | `helmet` | Sets secure HTTP response headers | 2 |
| backend | `jose` | Creates and verifies the JWT access tokens ([ADR-006](adr/006-authentication.md)); no dependencies of its own | 3 |
| backend | `cookie-parser` | Reads the refresh-token cookie (official Express middleware) | 3 |
| backend | `express-rate-limit` | Limits repeated login attempts | 3 |
| backend | `multer` | Parses file uploads (official Express middleware). Pinned to 2.5.0 although it was only 12 days old when added, because 2.0–2.4 have a denial-of-service advisory (GHSA-q7qp-rjg7-q26m) | 6 |
| backend | `nodemailer` | Sends notification emails over SMTP (F-15). SMTP is a protocol with many details (commands, encodings, header safety) that should not be written by hand. No dependencies of its own, no install scripts, about 37 million downloads a week, ships its own TypeScript types. Pinned to 10.3.1, two weeks old when added, instead of the newest release of two days before | 7 |

Charts are own components (§6 *Charts*): no chart library was needed for the dashboards and reports of Step 8. One would be added only if that proves insufficient, and it must meet ADR-002.

**Development dependencies**

| Package | Why it's needed |
|---|---|
| `typescript` | Type checking with `tsc --noEmit` |
| `vite`, `@vitejs/plugin-react` | Frontend dev server with hot reload, and the production build |
| `sass` | Compiles SCSS to CSS during development and build (official Dart Sass; the browser only receives CSS) |
| `prisma` | CLI for migrations, client generation and Prisma Studio |
| `vitest` | Test runner for all three workspaces |
| `@vitest/coverage-v8` | The coverage report (`npm run test:coverage`): which lines of the source the tests run, measured with the coverage built into Node.js (V8). Made by the Vitest team in the same version as `vitest`, MIT, 8 small packages, no install scripts. Added in Step 10 to find the gaps in the tests |
| `@testing-library/react`, `@testing-library/dom`, `jsdom` | Rendering React components in tests (`@testing-library/dom` is a required peer of the React package) |
| `@playwright/test` | End-to-end browser tests |
| `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `prettier` | Linting and formatting (`@eslint/js` holds ESLint's own recommended rules) |
| `@types/node`, `@types/express`, `@types/cookie-parser`, `@types/multer`, `@types/react`, `@types/react-dom` | Type definitions |

**Built-ins used instead of packages:** `fetch`, `node:crypto` (Argon2id, random tokens, SHA-256, TOTP codes, AES-256-GCM), Node.js `--env-file-if-exists`, `node:events` (`EventEmitter`), streamed `fetch` responses for live updates, `<dialog>`, `Intl`.

**Version pinning and install scripts:**
- `.npmrc` sets `save-exact=true`, so `package.json` records exact versions and every upgrade is a deliberate change. `engine-strict=true` refuses installs on the wrong Node.js version.
- npm 11 only runs a package's install scripts once they're approved in the root `package.json` `allowScripts` field:
  - Approved: `prisma` and `@prisma/engines`, which set up Prisma's migration engine.
  - Denied: `@parcel/watcher`, an optional native file watcher bundled with Sass that Vite doesn't need.

**Security overrides (added 2026-09-18):**
- **The problem:** the Prisma 7.10 CLI (`prisma`) depends on versions of two libraries that have high-severity advisories: `mysql2` 3.15 (a MySQL driver Stubbi never uses) and `deepmerge-ts` 7 (merges Prisma's own config). npm's only suggested fix, `npm audit fix --force`, would downgrade to Prisma 6, so **don't run it**.
- **The fix:** the root `package.json` has an `overrides` section that makes npm install patched versions instead: `mysql2` 3.24.4 (3.25.0 since 2026-12-23) and `deepmerge-ts` 8.0.2. Prisma only calls `deepmerge()` on plain objects, which version 8's breaking changes don't affect. Prisma validate, generate, migrate and the Docker demo were checked with the overrides.
- **Result:** `npm audit` reports 0 vulnerabilities.
- **`effect` override (2026-11-20):** the Prisma CLI's config loader (`@prisma/config` 7.10) pins `effect` 3.20.0, which has a high-severity advisory (a slow regular expression in `Schema.TemplateLiteral`, fixed after 3.22.0). The override installs 3.22.4, a patch release of the same 3.x line. Prisma validate, generate and migrate were checked with it.
- **When to remove them:** once a Prisma release ships fixed versions itself. Check with `npm ls deepmerge-ts mysql2 effect` after upgrading Prisma.

**Dependency update of 2026-11-03:** 19 new advisories had been published since the last clean audit (4 high, 15 moderate).
- **Plain patch updates** fixed the four high-severity ones: `vite` 8.3.0 → 8.3.5, `zod` 4.6.5 → 4.6.7, `vitest` 5.0.1 → 5.1.0, plus `npm audit fix` for the transitive `body-parser`, `qs`, `fast-uri` and `undici`.
- **`minimatch` override (lint tooling only):** the remaining 11 advisories were one denial-of-service issue in `minimatch` 10, which ESLint and typescript-eslint use to match file patterns. Even their newest releases still require version 10, and npm's suggested fix was a downgrade to ESLint 4. The `overrides` section therefore pins `minimatch` 11.0.4.
  - Because that is outside the range those packages declare, it was verified, not assumed: with a deliberately broken probe file in place, ESLint checked **the same 107 files and reported exactly the same problems** before and after the change.
  - **When to remove it:** once ESLint and typescript-eslint depend on `minimatch` 11 themselves. Check with `npm view eslint dependencies.minimatch`.
  - **Raised to 11.0.10 on 2026-12-01:** a new high-severity advisory (slow compiling of long wildcard patterns, a regression in 11.0.0) covers 11.0.0 to 11.0.7; 11.0.10 is a patch release of the same version. `npm audit` reports 0 vulnerabilities again.

**Dependency update of 2026-12-01:** two new advisories made CI's `npm audit` fail.
- `react-router` 8.4.0 → 8.5.3 (high: a denial of service during server-side rendering and prototype pollution in its data deserializer; Stubbi renders only in the browser, but the fix is a minor update within version 8). It adds no new packages.
- `cross-spawn` 7.0.6 → 7.1.2 (critical: command injection on Windows when spawning batch files; used by ESLint and the Prisma CLI's tooling), a lockfile update inside the range they already allow.
- **Result:** `npm audit` reports 0 vulnerabilities again; every check and the end-to-end tests pass with the new versions.

**Dependency update of 2026-12-23:** new advisories for four packages made CI's `npm audit` fail again. The API and the web page use none of the four: three are development or test tools, and `mysql2` is only in the backend image because the Prisma CLI, which applies the migrations when the container starts, brings it along.
- `vite` 8.3.5 → 8.3.8 (critical: a development server that is open to the network can be made to run code; Stubbi's listens on this computer only). A patch update, not the newer 8.4.
- `mysql2` override 3.24.4 → 3.25.0 (high: SQL injection in one MySQL mode; Stubbi uses PostgreSQL, so the driver is never used). 3.25.0 is the first version with the fix. npm suggests Prisma 8 instead, a major version, so `npm audit fix --force` is still not the way.
- `parse5` 8.0.1 → 8.1.1 (high: denial of service; `jsdom` uses it in the component tests) and `semver` 6.3.1 → 6.3.2 and 7.8.5 → 7.8.6 (moderate: denial of service; the lint tools use it): lockfile updates inside the ranges those packages already allow.
- **Result:** `npm audit` reports 0 vulnerabilities; every check, the end-to-end tests, the migrations on an empty database and the Docker images work with the new versions.

## 4. Repository layout

```text
stubbi/
├── package.json              # npm workspaces, root scripts, allowScripts
├── package-lock.json         # exact dependency tree, committed
├── .npmrc  .nvmrc            # exact versions; Node.js 24.21.0
├── tsconfig.base.json        # strict TypeScript settings shared by all workspaces
├── eslint.config.js  .prettierrc.json
├── compose.yaml              # development: PostgreSQL and Mailpit (catches emails)
├── compose.prod.yaml         # laptop demo: whole app on http://localhost:8080
├── playwright.config.ts      # end-to-end test setup
├── scripts/                  # backup.ts, restore.ts (+ compose.ts): back up and restore the demo
├── backups/                  # the demo's backups (ignored by git and Docker)
├── .github/                  # CI workflow, PR template
├── docker/
│   ├── backend.Dockerfile    # multi-stage: install + Prisma generate → runtime
│   ├── frontend.Dockerfile   # multi-stage: Vite build → nginx
│   ├── nginx.conf            # serves the app, proxies /api to the backend
│   ├── security-headers.conf # Content-Security-Policy and other headers for the app
│   ├── offline-check.yaml    # starts the demo without a way to the internet (Step 11)
│   └── postgres/init/        # creates the stubbi_test database
├── e2e/                      # Playwright tests
├── shared/
│   └── src/
│       ├── index.ts
│       ├── enums.ts          # roles, ticket statuses, priorities
│       ├── errors.ts         # API error codes and error response shape
│       ├── health.ts         # GET /api/health response
│       └── …                 # one file per resource as features arrive: auth.ts, tickets.ts …
├── backend/
│   ├── prisma.config.ts      # Prisma CLI settings (loads backend/.env)
│   ├── vitest.config.ts      # tests run against the stubbi_test database
│   ├── prisma/
│   │   ├── schema.prisma     # database models
│   │   ├── migrations/       # generated SQL, committed
│   │   ├── seed.ts           # demo accounts and starter categories (db:seed)
│   │   ├── demo-seed.ts      # realistic demo company for the defence (db:seed:demo)
│   │   ├── demo-data.ts      # its people, teams, articles and ticket stories
│   │   └── clean-test-data.ts # deletes leftover end-to-end test data (db:clean-test-data)
│   └── src/
│       ├── server.ts         # starts the HTTP server
│       ├── app.ts            # creates the Express app: middleware + routes
│       ├── config.ts         # reads and validates environment variables
│       ├── db.ts             # the Prisma client instance
│       ├── generated/prisma/ # Prisma client code (generated, git-ignored)
│       ├── lib/              # errors, password hashing, logger, event bus
│       ├── middleware/       # requireAuth, requireRole, validate, originCheck, errorHandler, requestLogger
│       └── modules/
│           ├── health/       # GET /api/health (Step 2)
│           ├── auth/         # auth.routes.ts, auth.service.ts, auth.test.ts
│           ├── users/
│           ├── stats/        # profile statistics (F-22)
│           ├── categories/
│           ├── groups/       # + groups.policy.ts (who may do what with a group)
│           ├── tickets/      # + tickets.policy.ts, ticket-status.ts (state machine), comments
│           ├── attachments/  # downloads (uploads arrive through tickets/)
│           ├── notifications/ # + notifications.events.ts (who is told), notifications.stream.ts (live)
│           ├── sla/
│           ├── articles/     # knowledge base (search via lib/fulltext.ts)
│           ├── reports/
│           └── audit/        # reads the audit log (F-28); lib/audit.ts writes it
├── frontend/
│   ├── index.html
│   ├── vite.config.ts        # dev server (proxies /api) and production build
│   ├── vitest.config.ts      # component tests in jsdom
│   └── src/
│       ├── main.tsx          # renders the app
│       ├── router.tsx        # all routes with their loaders and actions
│       ├── api/              # fetch wrapper + one file per resource
│       ├── auth/             # current-user context, route protection
│       ├── components/       # own UI components: Button, TextField, Table, Dialog …
│       ├── layouts/          # app shell: sidebar, top bar, account menu, live updates
│       ├── pages/            # login/, tickets/, admin/, home/ (the dashboard) …
│       ├── tickets/  articles/ # helpers for the ticket and help pages (labels, search …)
│       ├── forms/  lists/    # focus on the first error; sortable tables
│       ├── theme/            # light / dark theme
│       └── styles/           # global SCSS, design tokens, mixins
└── docs/
```

The tree shows the main folders; the paragraph below lists what each step added. **Step 12** (ADR-011) replaces the header with a sidebar and a top bar: `layouts/AccountMenu.tsx` (avatar, profile, theme, *Log out*), the components `Icon` (the app's line icons), `Avatar` (initials in a colour) and `ThemeChoice` (System, Light or Dark), and the hook `theme/useTheme.ts` that `ThemeSwitch` and `ThemeChoice` share; the root loader also counts the active tickets for the sidebar. It restyles the shared components: `Badge` gets a dot and a violet `progress` tone, `TicketPriorityBadge` becomes an arrow and a word, `Button` gets a third kind (`quiet`), `StatTile` takes an icon and an attention label instead of the coloured tile around it, and `FileInput` shows a drop zone (the browser's file input stays, hidden from sight). The ticket list gets a one-row filter bar, rows that open their ticket with a click anywhere (the title's link is stretched over the row), avatars for people and chips for groups (`pages/tickets/list/AssigneeCell.tsx`) and relative times (`formatTimeAgo()`, the exact date in the tooltip). The ticket page (`pages/tickets/detail/`) becomes two columns from 1100 px (the details and deadlines in an `<aside>` that comes first in the page's order and sits on the right; for Support and Admin the assignees are a bar across the page right under the title, `AssignControl.tsx`, with *Assign to me* and one *+ Add* disclosure for people and groups), `MoreActions.tsx` holds *Close as…* and *Delete* behind a "…" disclosure, the timeline shows changes as short lines with an icon and comments as cards with the author's avatar, and a running deadline gets a bar of the time used (`timeUsed()` in `tickets/sla.ts`). The login page gets its indigo panel (`LoginFrame`), and `AppLayout` leaves its header out there. **Step 9** adds two-factor login (ADR-010) to the `auth` module (`two-factor.service.ts`: the code step of the login, setup, recovery codes, turning it off, an admin's reset) with `lib/totp.ts` (the codes, RFC 6238, with `node:crypto`) and `lib/secret-box.ts` (AES-256-GCM for the stored secrets); `middleware/require-auth.ts` adds `requireNewPassword` for the setup routes; the frontend adds `api/twoFactor.ts`, the components `QrCode` and `RecoveryCodes`, the code step on the login page, the setup page `pages/two-factor/`, `TwoFactorSection` on the profile and `ResetTwoFactorDialog` on the users page. It adds team queues to the existing modules: `categories` keeps each category's team, `tickets` routes a new ticket to it, filters the queue (`inQueueOf()`) and has `takeTicket()` (with `canTake()` in `tickets.policy.ts`), and `groups` counts each group's queue; the frontend adds the queue view with `TakeButton` and the list's own action `ticketsAction.ts`, `TakeTicketButton` on the ticket page, and `TeamSelect` and `EditCategoryDialog` on the categories page. It adds the satisfaction rating to the `tickets` module (`rateTicket()`, and `canRate()` in `tickets.policy.ts`) with `summarizeRatings()` in `shared/src/tickets.ts` for the reports and statistics; the frontend adds the `Stars` component and `TicketRating` on the ticket page. It also adds the `articles` module (`articles.service.ts`: who reads, writes and deletes which article, and the article search) and `lib/fulltext.ts` (turns typed words into a PostgreSQL search query); the `tickets` module adds `ticket-search.ts` (the full-text part of the ticket search); `shared/` adds `articles.ts` (the schemas and `summarize()`); the frontend adds `api/articles.ts`, `articles/` (`useArticleSearch`, a search that waits for a pause in typing, and `ArticleLinkPicker`, the article search in the comment editor), `ArticleSuggestions` on the New ticket form and the Help pages `pages/help/` (list and search, article, editor). It adds the `sla` module (`sla.service.ts`: the targets, `targetFor()` for the tickets service and `overdueWhere()`, the overdue rule as a database condition); `shared/` adds `sla.ts` (the schemas, `dueDates()` and `slaState()`, the overdue rule as a pure function both sides use); the frontend adds `api/sla.ts`, `tickets/sla.ts` (the words for a deadline's state), the `OverdueBadge` component, `SlaDeadlines` on the ticket page and the admin page `pages/admin/sla/`. **Step 8** adds the `reports` module (`reports.service.ts` with the overview, the report for a range of days and the CSV export; admins only) and `lib/csv.ts` (CSV writing with safe cells); `shared/` adds `reports.ts` and `labels.ts` (the words for statuses, priorities and close reasons, used by the screens and by the export); the frontend adds `api/reports.ts`, the components `BarList` and `LineChart`, the dashboard on the home page (`pages/home/`, with `TicketShortList`) and the Reports page (`pages/admin/reports/`). **Step 7** adds the `notifications` module (`notifications.events.ts` decides who is told and writes the notifications and emails; `notifications.service.ts` and `notifications.routes.ts` serve a person's own list and email switch; `notifications.stream.ts` keeps the open live streams and writes the events on them), `lib/events.ts` (the event bus) and `lib/mailer.ts` (nodemailer); `shared/` adds `notifications.ts` and `mentionTargets()` in `mentions.ts`; the frontend adds `api/notifications.ts`, `api/liveUpdates.ts` (reads the live stream and reconnects) with the hook `layouts/useLiveUpdates.ts` (reloads the page's data on an event), the components `NotificationBell` (the bell with its panel) and `NotificationList` (notifications as links, used by the bell and the page), the notifications page and the email switch on the profile. **After Step 6** the backend contains the `health`, `auth`, `users`, `categories`, `groups`, `stats`, `tickets` and `attachments` modules (`tickets` holds the lifecycle table `ticket-status.ts`, the permission rules `tickets.policy.ts`, both pure functions, and the comments, internal notes and uploads; `attachments` serves downloads), `lib/` (errors, logger, password, tokens, audit, params, prisma-errors, search, uploads) and `middleware/` (request logger, error handler, requireAuth/requireRole/requirePasswordChanged, validate, origin check). `shared/` adds the ticket and comment schemas, `attachments.ts` (file limits and the type allow-list) and `ids.ts` (the 32-bit ID limit and the repeated-query-parameter helper). The frontend contains `api/` (client, auth, health, users, categories, tickets, attachments, groups), `auth/` (context and route guards), `tickets/` (labels, date and file-size formatting, file checks, participants, the @-mention suggestions with groups, `@all` and the roles, pictures placed in a text), the components `AppIcon` (the ticket-stub icon in the header, an inline SVG in the theme's colours), `ThemeSwitch` (the sun/moon button), `UserName` (a person's name, a link to their profile for admins) with `AssigneeNames`, `StatTile` (one headline number), `ColumnChart` (a small column chart in HTML and CSS, with a table view), `Button`, `Badge`, `TicketStatusBadge`, `TicketPriorityBadge`, `PageLoader`, `TextField`, `TextArea`, `MarkdownEditor` (toolbar, Write/Preview, file drop), `Markdown` (safe display, attached pictures), `PictureViewer` (large picture with zoom and previous / next), `FileInput`, `PasswordField`, `FormError`, `FormActions`, `Table` (column headings that sort), `Select`, `Dialog`, `Pagination` (replaced by `LoadMore` on 2026-12-01), the `AppLayout` shell and the home, login, change-password, profile, tickets (list, new, detail with the *Activity* timeline, *Files* section, comment form and assigning people and groups), groups (Support and Admin: members, requests to join), admin (users, categories), forbidden, not-found and error pages. A page's error is shown inside the layout, so the menu stays available.

## 5. Backend

### 5.1 Module map

```mermaid
flowchart TB
    subgraph backend["backend: Express modular monolith"]
        direction TB
        auth["auth<br/>login, logout, me, password"]
        users["users<br/>accounts, roles"]
        categories["categories"]
        groups["groups<br/>members, join requests"]
        stats["stats<br/>profile statistics"]
        tickets["tickets<br/>CRUD, assignment, status machine,<br/>comments, internal notes, uploads"]
        attachments["attachments<br/>download"]
        sla["sla<br/>targets, overdue rule"]
        notifications["notifications<br/>who is told, in-app, email, live stream"]
        mailer["lib/mailer.ts<br/>nodemailer, SMTP"]
        reports["reports<br/>overview, report by range, CSV export"]
        articles["articles<br/>knowledge base, article search"]
        audit["audit<br/>shows the audit log"]
        fulltext["lib/fulltext.ts<br/>words → search query"]
        shared_mw["middleware + lib<br/>auth, validation, errors, events"]
        prisma["db.ts: Prisma client"]
    end

    users -->|"admin resets<br/>two-factor login"| auth
    users -->|"leaving groups"| groups
    tickets -. "reads" .-> users
    tickets -. "reads" .-> categories
    tickets -. "reads groups<br/>and members" .-> groups
    groups -. "counts each queue" .-> tickets
    stats -. "reads tickets, history,<br/>outcome records" .-> tickets
    tickets --> sla
    attachments --> tickets
    reports -. "reads tickets, comments,<br/>categories, users" .-> tickets
    reports --> stats
    reports --> sla
    tickets -. "events" .-> notifications
    notifications --> mailer
    articles -. "reads" .-> categories
    articles & tickets --> fulltext
    audit -. "reads names" .-> users & categories & groups
    notifications -. "reads a ticket's people,<br/>groups and comments" .-> tickets
    auth & users & categories & groups & stats & tickets & attachments & sla & notifications & reports & articles & audit --> prisma
```

**The audit log** (F-28) is written in one place and read in another:

```mermaid
flowchart LR
    change["An admin's change<br/>users, groups, categories, sla,<br/>auth, tickets, articles"] --> record["recordAudit()<br/>lib/audit.ts"]
    record -->|"only ever adds rows"| log[("AuditLog")]
    log --> service["audit.service.ts<br/>IDs → names,<br/>details → a sentence"]
    service --> endpoint["GET /api/audit-log<br/>admins only"] --> page["AuditLogPage.tsx"]
```

An entry stores IDs and a small JSON object (`details`). `audit.service.ts` looks up the names for a whole page of entries at once (one query each for people, categories and groups) and puts the details into words. Details it doesn't understand leave the sentence out instead of failing the page. Someone who adds a new audit action adds it to `auditActionSchema`, a label to `AUDIT_ACTION_LABELS` (TypeScript complains otherwise) and, if it has details, a case to `describe()`.

Comments and uploads live in the `tickets` module, because every rule about them depends on the ticket (who may see it, its status); `lib/uploads.ts` holds the file handling they share. Only the download has its own `attachments` module. `stats` (profile statistics, F-22) only reads: it counts tickets, history entries and comments with plain queries and sums them up in TypeScript (the tickets a person was on are passed to the queries as conditions, never as long lists of IDs, see *Performance*); when a ticket is resolved or closed, the tickets service records who was on it then in `TicketOutcomeMember`, which `stats` reads (the dotted arrow means "reads the data of", not a call). `groups` holds the group rules (`groups.policy.ts`, pure functions like the ticket rules); the tickets module reads a ticket's groups and their members straight from the database, and `users` calls `groups` to write the audit entries when someone whose role becomes Requester leaves their groups. Solid arrows are service calls. The dotted "events" arrow is the **event bus** (`lib/events.ts`), built on Node's own `EventEmitter`: `tickets` announces `ticket.created`, `ticket.assigned`, `ticket.commented` and `ticket.statusChanged` (and `ticket.changed` for anything at all, for the live stream), `notifications` reacts. That way `tickets` doesn't need to know that notifications exist.

**How a notification comes about** (F-14, F-15):

```mermaid
sequenceDiagram
    autonumber
    participant S as tickets.service.ts
    participant DB as PostgreSQL
    participant Bus as lib/events.ts
    participant N as notifications.events.ts
    participant M as lib/mailer.ts
    participant MP as Mailpit (SMTP)

    S->>DB: Save the comment and the history entry (one transaction)
    S->>Bus: publish ticket.commented (ticket, actor, comment IDs)
    Note over S: The request is answered now and doesn't wait for the rest
    Bus->>N: Run the handler
    N->>DB: Load the ticket's people, the comment and its mentions
    N->>N: Decide who is told: not the actor, nobody who may not read it, each person once
    N->>DB: Insert one Notification per person
    N->>M: An email to each of them who left emails switched on
    M->>MP: SMTP
```

- An event is announced only **after** the change is saved, so a listener never reacts to something that was undone. It carries IDs; the listener loads what it needs.
- A handler runs on its own: the request doesn't wait for it, and a failure in it (say, the mail server is down) is logged and never fails the request. The price is that a notification can, rarely, be lost if the server stops in that moment; the ticket and its history are never affected.
- `notifications.events.ts` holds every rule about who is told (docs/vision-and-features.md §9 *Notifications*). Whatever the rules pick, the last step leaves out everyone who may not see the ticket (the same rule as `canView`), so a notification can never tell someone about a ticket they can't open. The sentence is stored with the notification, as it was written.
- Emails are plain text and go through `lib/mailer.ts`. Without `SMTP_HOST` no emails are sent and everything else works, which is how the automated tests run.
- **Password links** (ADR-012) are emails too, sent by `modules/auth/password-links.service.ts`. An admin's request waits for the email (not through the event bus), because it has to know whether it went out: a reset changes nothing if it didn't. *Forgot your password?* is the other way round: the route answers `204` at once and makes and sends the link afterwards, so the answer time doesn't reveal which emails have accounts (found by the security review). Changing someone's email voids their open links.

### 5.2 Request lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant MW as Global middleware
    participant Auth as requireAuth + requirePasswordChanged
    participant V as validate(schema)
    participant R as tickets.routes.ts
    participant S as tickets.service.ts
    participant DB as Prisma / PostgreSQL
    participant E as errorHandler

    B->>MW: POST /api/tickets/1042/status with an Authorization Bearer header
    MW->>MW: helmet headers, JSON body, cookies, request log
    MW->>Auth: Request
    Auth->>Auth: Check the access token's signature and expiry (no database lookup)
    alt No valid token, or a new password or two-factor setup still needed
        Auth->>E: Throw 401 or 403 error
        E-->>B: JSON error response
    end
    Auth->>V: req.auth is set
    V->>R: Body matches the shared Zod schema
    R->>S: changeStatus(user, 1042, input)
    S->>DB: Load ticket
    S->>S: Check policy and allowed transition
    S->>DB: Update ticket, add comment and TicketEvent in one transaction
    S-->>R: Updated ticket
    R-->>B: 200 OK with JSON
```

Routes that only some roles may use add `requireRole(...)` after these two (e.g. the reports, for admins). The `Origin` check (`originCheck`) only runs on `/api/auth`. Express 5 forwards errors thrown in `async` handlers to `errorHandler` automatically. Services throw typed errors (`NotFoundError`, `ForbiddenError`, `ConflictError`), and `errorHandler` turns them into the [error format](api-conventions.md#4-errors).

### SLA (Step 9)

A ticket's deadlines are **stored**, not worked out from the targets each time: so later target edits don't rewrite the past (docs/vision-and-features.md §6). Whether a ticket is **overdue** is worked out at the moment of the request, because it changes with the clock and nothing would update a stored flag.

```mermaid
flowchart LR
    created["Ticket created"] -->|"createdAt + targets<br/>(targetFor)"| deadlines[("responseDueAt<br/>resolutionDueAt")]
    priority["Priority or category<br/>changed"] -->|"createdAt + new targets;<br/>a met deadline stays"| deadlines
    reply["First public reply<br/>by Support/Admin"] --> responded[("firstRespondedAt")]
    resolved["Resolved"] --> resolvedAt[("resolvedAt")]
    deadlines & responded & resolvedAt --> rule{"slaState() / overdueWhere()<br/>at the moment of asking"}
    rule --> badge["Overdue badge, filter,<br/>dashboard tile"]
    rule --> reports["Compliance in the reports"]
```

- **Which targets** ([ADR-013](adr/013-sla-per-category.md)): `targetFor(db, priority, categoryId)` in the `sla` module is the only place that decides: the category's row in `CategorySlaTarget` if the category has its own table (all four rows), otherwise the default table `SlaTarget`. Creating a ticket and changing its priority or category all go through it.
- `tickets.service.ts` reads the target with `targetFor()` inside the same transaction that writes the ticket, and records the first response in the transaction that saves the comment. Only the first one counts (`updateMany … where firstRespondedAt is null`).
- The overdue rule exists twice on purpose, in one meaning: `slaState()` in `shared/` for one ticket (the API sends its result with each ticket), and `overdueWhere()` in the `sla` module as a Prisma condition, so the database can filter and count. Both are tested against the same cases.
- The API leaves a ticket's `sla` out for requesters (null), and ignores the `overdue` filter for them.

### Full-text search (Step 9)

The ticket list and the knowledge base search with PostgreSQL's own **full-text search**, no extra search engine. PostgreSQL turns a text into a list of word stems (`to_tsvector('english', …)`: "Keyboards are repeating" becomes `keyboard`, `repeat`; common words such as "are" are dropped) and checks it against a query of stems (`to_tsquery`). `lib/fulltext.ts` builds that query from what was typed: it keeps only letters and digits (so nothing typed can act as a search operator), at most 10 words, each of 3 or more characters also as the start of a longer word (`keyb:*`; shorter ones must match whole, or `a:*` would match nearly everything), joined by `&` (every word) or `|` (any word, for the suggestions).

```mermaid
flowchart LR
    typed["Typed text<br/>'keyboard repeats'"] --> fq["lib/fulltext.ts<br/>keyboard:* & repeats:*"]
    fq --> tq["to_tsquery('english', …)<br/>keyboard:* & repeat:*"]
    subgraph db["PostgreSQL (GIN indexes on the same expressions)"]
        tv1[("Ticket: title + description")]
        tv2[("Comment: body")]
        tv3[("Article: title + body")]
    end
    tq -->|"@@ matches, ts_rank scores"| db
    db --> ids["Matching IDs with a rank"]
    ids --> prisma["Prisma: permission filters,<br/>other filters, page"]
    prisma --> page["Page of results,<br/>best match first"]
```

- **The search finds IDs, Prisma does the rest.** The raw SQL (`prisma.$queryRaw`, which sends the typed words as a parameter, never as part of the SQL) only returns matching IDs and their rank. The usual Prisma queries then apply who may see what and the other filters, so the permission rules stay in one place.
- **A ticket matches as a whole.** The words may be spread over the title, the description and several comments. `ticket-search.ts` first takes the tickets where any word appears (fast, through the indexes), then joins each one's text and its visible comments that contain at least one of the words into one document and keeps those with every word (a comment with none of the words can't change that). Internal notes join the document only for Support and Admin. The document step is a `MATERIALIZED` CTE, so PostgreSQL builds each document once instead of once for the check and again for the rank (see *Performance*). A requester's search only looks at their own tickets, and at most the 1,000 best matches come back, so the work and the list of IDs handed to Prisma stay small. The ticket's own text gets weight A and comments weight C, so `ts_rank` puts tickets that are *about* the words first. Searching for a part of the title (`ILIKE`) and for a number still work as before, combined with OR.
- **Indexes Prisma can't describe.** The GIN indexes are on expressions (`to_tsvector('english', "title" || ' ' || "description")`), which `schema.prisma` can't express, so they are written by hand in the migration. Prisma's migration check leaves expression indexes alone (tested: a new migration doesn't try to drop them). The queries repeat the exact expression and the literal `'english'`, otherwise PostgreSQL wouldn't use the index.

### Performance (Step 10)

The requirement is ticket list and detail responses under 500 ms with 10,000 tickets on the demo laptop, and every list paginated (docs/vision-and-features.md §10). It was measured with generated data: 10,000 tickets over two years, 342 users, 6 groups, 73,000 comments, 67,000 history entries, 109,000 notifications and 200 articles. Each endpoint was called 20 times after a warm-up, as a requester with 250 tickets, a Support user on about 2,400 tickets and an admin. The scripts (data generator and measurement) are kept outside the repository, in the author's local `.claude/perf/` folder.

| Endpoint (median, ms) | Before | After |
|---|---|---|
| Ticket list: default, every filter, tab and sort by a column, page 500, detail with 150 comments | 4–12 | 4–12 |
| Search as Support ("printer", two words, a frequent word) | 205–343 | 40–101 |
| Sort by the Assignees column | 114–145 | 76–93 |
| Profile statistics of a busy Support user | 273 | 57 |
| Reports: summary for 1 year / 2 years | 214 / 267 | 109 / 140 |
| CSV export of 1 year (1.5 MB) | 291 | 175 |

Every list endpoint takes `page` and `pageSize` with at most 100 per page (`shared/src/pagination.ts`); a bigger `pageSize` is refused with 400. The ticket search returns at most 1,000 matches. Short lists of choices (groups, categories, the people for a dropdown) are not paginated. A ticket list request makes 10 queries (Prisma loads each included relation with its own query), a ticket detail 19, however many tickets there are: no "N+1" queries.

What made the difference:

- **No long lists of IDs in a query.** A query such as `WHERE "id" IN ($1, …, $2000)`, which Prisma writes for `{ id: { in: ids } }` and for loading a relation of many rows (`include`/`select` of a relation), grows with the data. In the development setup every query message of 16 KB or more also waited about 44 ms (measured with plain `pg`, independent of the SQL: most likely Docker Desktop's port forwarding on Windows). The statistics, the reports, the CSV export and the Assignees sort now pass *conditions* instead: Prisma turns `{ ticket: { createdAt: range } }` or `{ outcomeMembers: { some: { userId } } }` into a small sub-query, and the rows of related tables are read with flat queries and matched up by ticket ID in TypeScript. One `OR` of such conditions on comments made PostgreSQL choose a slow plan, so `firstReplyTimes()` runs one query per condition.
- **The search builds each document once**, and only from the matching comments (see *Full-text search*). Turning text into word stems is what costs the time.
- **Indexes** on `Comment(authorId, isInternal)` (what a person wrote) and `TicketEvent(actorId)` (a requester's reopenings). The other list filters and sorts already had theirs; at 10,000 tickets sorting by title, category or requester reads the whole table in under 10 ms, which needs no index.

### File uploads (Step 6)

A comment can carry up to 5 files, and files can also be attached to the ticket itself. Uploads are `multipart/form-data` requests, parsed by `multer` into memory (never more than 5 × 10 MB). Nothing is written to disk until every check has passed.

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant A as requireAuth + requirePasswordChanged
    participant M as multer (memory)
    participant S as service
    participant D as UPLOAD_DIR on disk
    participant DB as PostgreSQL

    B->>A: POST /api/tickets/42/comments (body, isInternal, files)
    A->>M: Logged in, password set
    M->>M: At most 5 files, 10 MB each (otherwise 400 / 413)
    M->>S: Fields + files in memory
    S->>DB: Load ticket: visible? may comment? (404 / 403 / 409)
    S->>S: Each file: allowed extension, first bytes match, safe name (400)
    S->>D: Write each file under a random name
    S->>DB: Comment + Attachment rows (+ status change) in one transaction
    alt Transaction fails
        S->>D: Delete the files written for this request
    end
    S-->>B: 201 with the updated ticket
```

- **The type is decided by the server**, from the extension on the allow-list (`shared/src/attachments.ts`), and the file's first bytes must match it (e.g. a PNG starts with `89 50 4E 47`). The browser's own claim is ignored.
- **Stored names are random** (`crypto.randomUUID()`), so the name a user chose never becomes part of a path. The original name is only stored in the database, for display and the download.
- **Downloads** go through `GET /api/attachments/:id/download`, which checks the same visibility rules as the ticket, hides files on internal notes from requesters, and sends the file with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`, so a browser never runs an uploaded file as a page.
- The access token is sent in a header, so a plain link can't download a file. The frontend fetches it with the token and hands it to the browser as a download.

### 5.3 Cross-cutting concerns

| Concern | Approach |
|---|---|
| Configuration | Environment variables loaded with `node --env-file-if-exists=.env` (in Docker, Compose sets them), validated with Zod in `config.ts`; the server refuses to start on invalid config |
| Validation | `validate(schema)` and `validateQuery(schema)` check the body and the query against shared Zod schemas; route IDs are checked with `parseIdParam()`. Fields a schema doesn't know are dropped, so they never reach the service |
| Errors | Typed error classes + one `errorHandler`; unexpected errors are logged with details and returned as a generic `500` |
| Logging | Small own logger in `lib/logger.ts` printing one JSON line per event, with a request ID for every request |
| Events | `node:events` `EventEmitter` in `lib/events.ts` with typed event names |
| Scheduled jobs | `setInterval` timers started in `server.ts`, every hour: close tickets that have been *Resolved* for 7 days (the history shows the system as the actor; this one also runs once at startup, to catch up), and delete expired refresh tokens |
| TypeScript rules | Erasable syntax only (no `enum`, no parameter properties); relative imports end in `.ts` |

## 6. Frontend

```mermaid
flowchart TB
    router["router.tsx<br/>routes with loaders and actions"]
    protected["Protected routes<br/>each loader checks the current user and role"]
    pages["Pages<br/>tickets, admin, dashboard"]
    components["Own components<br/>SCSS Modules + design tokens"]
    api["api/<br/>fetch wrapper per resource"]
    live["Live updates<br/>fetch stream"]
    backend["Backend /api"]

    router --> protected --> pages
    pages --> components
    router -->|"loaders and actions call"| api
    api -->|"fetch, access token in the Authorization header"| backend
    live -->|"listens to /api/notifications/stream"| backend
    live -->|"revalidate data"| router
```

- **Routing and data** use React Router's *data mode*:
  - A route's **loader** fetches the data a page needs before it renders.
  - A route's **action** handles form submissions.
  - After an action, React Router re-runs the loaders, so pages always show fresh data without a separate cache library.
- **Filters and pagination live in the URL** (`/tickets?status=NEW&pages=2`), so reloading or sharing a link keeps them. On the ticket list a filter goes into the URL as soon as it is chosen; the search box waits for a 500 ms pause in typing (or Enter), and its fields are controlled, so the box keeps its focus and text while the list reloads (`TicketsPage.tsx`).
- **Long lists grow while scrolling** (tickets, notifications, help articles, users, the audit log; since 2026-12-01, instead of *Previous* / *Next*). The address says how many pages are shown (`?pages=3`, `lists/pages.ts`), and the route's loader loads that many at once with `loadPages()`: as one request while that is at most 100 items, otherwise several of 100 sent together. `LoadMore` (`components/LoadMore/`) sits at the end of the list: an `IntersectionObserver` adds a page to the address when the end is less than a screen away (`replace`, so the back button doesn't step through every page; `preventScrollReset`, so the page stays where it is), a *Load more* button does the same for keyboard users, and a line read out by screen readers says *Showing 40 of 122 tickets*. Because the whole list is the loader's data, a live update or an action (e.g. *Mark all as read*) loads every shown row again, and a reload keeps the place. A new filter, search, tab or sort leaves `pages` out, so the list starts from the top. The API's paging is unchanged.
- **The ticket list fits its width** instead of scrolling sideways. The page is a CSS *container* (`container: tickets / inline-size` in `TicketsPage.module.scss`), so container queries react to the list's own width, with or without the sidebar. Below the width the table needs (measured with the demo data), the columns fold away one by one (Updated, Category, Created, Requester) and their values show in a grey line under the title (`.meta`, each piece visible only while its column is hidden, so screen readers never hear it twice); below 780 px every row becomes a card and the headings a row of *Sort by* buttons. The queue folds 120 px earlier for its *Take it* column. `Table` takes a `className` per column for this. The sideways scroll of `Table` stays as a last resort.
- **Protected routes.** On page load the root loader calls `POST /api/auth/refresh` once, which brings a new access token and the current user if the refresh cookie is still valid. Each protected page's loader then calls `requireUser()` (`auth/guards.ts`): it redirects to `/login` when nobody is logged in, to `/change-password` or `/two-factor/setup` when that comes first, and `requireRole()` sends to the *Forbidden* page when the role doesn't match.
- **Tokens.** `api/client.ts` keeps the access token in memory and sends it as `Authorization: Bearer` on every request. The refresh cookie is httpOnly and only goes to `/api/auth`; on a `401` the client refreshes once and repeats the request.
- **Own components** in `components/`, each a `.tsx` file plus a `.module.scss` file (see *Styling* below).
- **Forms** use plain `<form>` elements handled by route actions, with the shared Zod schemas giving field errors.
- **Live updates:** one open stream per logged-in user, in the browser tab that is visible, read with `fetch` ([ADR-009](adr/009-live-updates.md); §9). When an event arrives, the app calls `revalidate()` and the loaders of the current page fetch fresh data, the bell's included. Events that arrive together (a reply is "the ticket changed" plus "you were notified") are collected for a moment and cause one reload.
- **Who is online** (F-27): the open live streams already say who has the app open in a visible tab, so `onlineUserIds()` in `notifications.stream.ts` gives the users module that set for `GET /api/users` (`isOnline`). `lastActiveAt` is the newest `RefreshToken.createdAt` of each person (one is made at login and at every refresh, about every 10 minutes while the app is open), so nothing new is stored. The Users page loads its list again every 30 seconds while it is visible, so *Online* stays current.
- **The Users page** (`pages/admin/users/`, F-27): a slim list whose rows are one button each (stretched over the row, like the ticket list's links); a click opens `UserPanel`, a non-modal panel that slides in from the right (below the top bar's layer, so its menus open over it) with the details and every action, which open the existing dialogs (`EndSessionsDialog` for *End all sessions*). The focus moves to the person's name in the panel; Escape or *Close* puts it away and gives the focus back to the row.
- **Global state** is limited to the current user, stored in React context.
- **App shell** (`layouts/AppLayout.tsx`, ADR-011): once logged in, a **sidebar** with the logo, a *New ticket* button and the links with icons for the person's role (the admin pages under an *Admin* heading), and a **top bar** with the page's name, the bell and the **account menu** (`AccountMenu.tsx`: avatar, name and role; it opens *Profile*, the theme and *Log out*). Next to *Tickets* or *My tickets* the sidebar shows how many are active; the root loader asks `GET /api/tickets` for one active ticket and reads the total, so the API decides what is counted. Below 1024 px the sidebar is a drawer: the menu button in the top bar opens it, Escape, the close button, a click beside it or following a link closes it, and while it is open the page behind it is `inert` (no clicks, no Tab). The account menu and the bell's panel are disclosures (`aria-expanded`), closed with Escape (the focus goes back to their button) or a click elsewhere. The login page gets the whole window: an indigo panel with the name, *Every request, from first message to solved.* and three ticket stubs as decoration, next to the form (above it on a phone), with the sun/moon button in the form's corner (`LoginFrame` in `LoginPage.tsx`). Any other page before login (an error) has a slim header with the name, a *Dashboard* link and the sun/moon button.

### Styling (SCSS)

```text
frontend/src/
├── styles/
│   ├── global.scss        # imported once in main.tsx: the Inter font, resets, base element styles, loads the tokens
│   ├── _tokens.scss       # design tokens as CSS custom properties on :root
│   ├── _breakpoints.scss  # breakpoint values and a media-query mixin
│   └── _mixins.scss       # reusable snippets: focus ring, press (the click animation), visually hidden, text truncation
├── assets/fonts/          # Inter (regular and italic) and its licence
└── components/
    └── Button/
        ├── Button.tsx
        └── Button.module.scss   # styles scoped to this component
```

```scss
// Button.module.scss: a component style using the shared helpers
@use '../../styles/mixins';

.button {
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-md);
  background: var(--color-primary);
  color: var(--color-on-primary);

  &:hover { background: var(--color-primary-hover); }
  &:focus-visible { @include mixins.focus-ring; }
}
```

Rules:

- **Component styles** go in a `*.module.scss` next to the component. Vite turns class names into unique ones, so styles never leak between components.
- **The look** (indigo primary colour, slate greys, corner radii, two-layer shadows, the Inter font) is [ADR-011](adr/011-visual-redesign.md); the approved mockup is [`docs/design/redesign-mockup.html`](design/redesign-mockup.html). Since 2026-12-01 the light theme's backgrounds are a soft lavender grey instead of white, which the author found too bright: cards `#f6f6fc`, the page `#e6e6f2`, the sidebar between the two (`--color-surface-sidebar`); the faint text, the form fields' edges and the second chart colour were darkened a little so their contrast still passes. Both themes also get a tint at the top of the window that fades out about halfway down (`--fill-page` on `body`, a fainter `--fill-sidebar` on the sidebar, both `background-attachment: fixed` so the band stays at the top while the page scrolls): lavender in the light theme, indigo in the dark one. Text never sits on its deepest part with less than 5.0:1 (the faint text is `#4c5464` in the light theme for this).
- **Colours, spacing, font sizes and radii are CSS custom properties** (`var(--color-primary)`), defined in `_tokens.scss`. They work at runtime (they are what switches the theme, see *Dark mode* below) and show up in browser dev tools. SCSS variables are only for build-time values, such as breakpoints in media queries.
- **Fills in the primary colour** go through their own tokens (`--fill-primary`, `--fill-new-ticket`, `--fill-brand` and the colours of text on them): plain indigo in the light theme, gradients in the dark one, which the author chose for more glow (the main buttons from indigo to violet, the login panel an indigo glow from its top left corner). *New ticket* in the sidebar is an indigo-to-violet gradient with a soft glow in both themes, lifted a little on hover; on its own page a ring goes round it. White text keeps 5.0:1 or more on them; the ratios are in `_tokens.scss`.
- **Ticket statuses have one colour each** (`TicketStatusBadge`): *New* blue (`info`), *In progress* violet (`progress`), *Waiting on requester* amber (`warning`), *Resolved* green (`success`), *Closed* grey (`neutral`). Priorities are an arrow and a word (`TicketPriorityBadge`): *Urgent* red, *High* amber, *Medium* and *Low* grey. The words always say it too.
- **Use the named colours** (`--color-text`, `--color-surface`, `--color-surface-subtle`, `--color-border`, …), not the grey scale `--color-neutral-*`: only the named ones change with the theme. The grey scale is for something meant to look the same in both themes (the picture viewer).
- **Contrast (WCAG 2.1 AA), in both themes:** text at least 4.5:1 on whatever it sits on; the edges of form fields, focus rings and other marks that must be seen at least 3:1. Pick the token by its job:
  - `--color-border` is a quiet line between parts of the page (cards, table rows). It is too faint for a field's edge.
  - `--color-border-strong` is the edge of a text box, select, text area, file picker or the Markdown editor's box: 3.9:1 on a card and 3.4:1 on the page background in the light theme, 3.9:1 and 4.2:1 in the dark one.
  - `--color-text-muted` is the faintest colour for text, and also for placeholder text (`::placeholder` in `global.scss`; browsers' own grey is too light). Don't dim text further with `opacity`.
  - Inside the picture viewer, which is dark in both themes, the focus ring is white (the viewer sets `--color-primary` to `--color-neutral-0` for itself).
  - A new colour pair is checked by computing its ratio, not by eye.
- **Use the Sass module system:** `@use` and `@forward`, never `@import`. `@import` is deprecated and will be removed from Sass.
- **Keep nesting to at most three levels**, so selectors stay readable.
- **No inline styles** in components, except for values computed at runtime (e.g. a chart bar's width).

### Charts

The dashboards and reports (F-16, F-17) draw their charts with own components, built with the `dataviz` skill's rules:

| Component | For | How |
|---|---|---|
| `StatTile` | One headline number | A label, the number, a short hint |
| `BarList` | A handful of named amounts (by status, by category, per person) | HTML and CSS. One row per item, a thin bar from a common left line, **the number printed at the bar's tip** |
| `ColumnChart` | One series over time (profile statistics) | HTML and CSS columns with a tooltip and a table view |
| `LineChart` | One or two series over time (created vs. resolved) | The lines are SVG, stretched to the box; everything with text (scale, labels, legend, tooltip) is HTML laid over it, so text stays sharp at every width |

- **The form follows the data's job.** A single number is a tile, not a chart. Amounts by name are bars. Change over time is a line. Two measures never get two different axes. A total that only grows (all closed tickets) is not drawn next to current amounts: as a bar it would flatten them.
- **Colour.** Bars of one series have one colour; the label says which bar is which. The line chart's two series use `--chart-series-1` and `--chart-series-2` (`_tokens.scss`), with their own values for the dark theme. Both pairs were checked with the skill's palette validator against the surface colour: far apart for colour-blind readers too, and at least 3:1 on the surface. Text never wears a series colour.
- **Nothing depends on colour or on hovering.** The line chart has a legend and a table with every number (*Show as a table*); bars print their numbers. The line chart's tooltip follows the pointer to the nearest step, so nobody has to hit a 2px line; the arrow keys do the same once the chart has the focus, and on a touch screen a tap picks the step under the finger.
- **The dashboard's cards** (the short ticket lists, the overview's charts) sit in CSS columns, up to three of at least 20rem (`columns` in `HomePage.module.scss`): each card goes straight under the one above it in its column, so cards of different heights leave no gaps. Keyboard and screen readers keep the page's order.
- **One row of filters above the charts** (Reports page) decides the range for everything below it, so all numbers on the page belong together. While another range loads, the old report stays on screen, dimmed.

### Dark mode

The app has a light and a dark theme (F-20). Both use the same named colour tokens; `_tokens.scss` gives them light values on `:root` and dark values in a Sass mixin (`dark-colors`). Which set applies depends on the `data-theme` attribute on `<html>`:

| `data-theme` | When | Shows |
|---|---|---|
| (none) | Nothing chosen yet, the default | Dark if the computer is set to dark (`@media (prefers-color-scheme: dark)`), otherwise light |
| `light` | *Light* chosen (or the sun clicked before login) | Light, whatever the computer is set to |
| `dark` | *Dark* chosen (or the moon clicked) | Dark |

```mermaid
flowchart LR
    start["Page load:<br/>public/theme-init.js"] --> apply["set or remove data-theme on &lt;html&gt;<br/>(applyTheme() in theme.ts)"]
    switch["Theme in the account menu,<br/>sun/moon button before login,<br/>or a choice in another tab"] --> save["saveTheme():<br/>localStorage 'stubbi-theme'"] & apply
    apply --> css["_tokens.scss picks<br/>the light or dark values"]
    system["Computer's light/dark setting"] -. "only without data-theme" .-> css
```

- `frontend/src/theme/theme.ts` reads, saves and applies the choice. It is kept in the browser's `localStorage`, not in the account, so it works on the login page too. If storage is blocked, the theme simply follows the system.
- `frontend/public/theme-init.js` applies the saved theme on page load. `index.html` loads it as a plain script in `<head>`, which runs before the browser draws anything, so the page doesn't flash in the other theme first (the app's own code runs too late for that). It is a file, not inline, because the security headers only allow the site's own scripts. It repeats the storage key and values of `theme.ts`.
- **Two controls** choose it, both through the hook `theme/useTheme.ts` (which also follows a choice made in another tab, through the browser's `storage` event):
  - Once logged in, `ThemeChoice` in the account menu: *System*, *Light* or *Dark* as three radio buttons drawn as one segmented control. *System* goes back to following the computer.
  - Before login, `ThemeSwitch` in the slim header: an icon button, a moon in the light theme and a sun in the dark one; its label ("Switch to dark theme") says what a click does. While nothing is chosen it asks the browser which theme the computer uses (`shownTheme()`, `matchMedia`) to pick the icon, and redraws when that changes.
- Pictures sit on a light background in both themes, so see-through pictures stay readable.
- `color-scheme: light | dark` tells the browser too, so its own parts (scroll bars, date pickers, select lists) match.
- The dark values keep at least 4.5:1 contrast for all text (WCAG AA), like the light ones.
- The colour themes (next section) sit on top of this: each has its own light and dark values.
- **A new component needs nothing extra for dark mode,** as long as it uses the named colour tokens. A new colour gets a light value on `:root` and a dark one in `dark-colors`.

### Colour themes

Besides light and dark, everyone can pick one of seven colour themes in the account menu (F-26). It works like dark mode, one level up: `theme/palette.ts` puts `data-palette="<id>"` on `<html>` (*Blue Serenity* is the default, also when nothing is saved; nothing for *Legacy Lavender*, which keeps the colours of `_tokens.scss`), and `styles/_palettes.scss` gives each theme a light and a dark set of the same tokens.

| Piece | Where | What it does |
|---|---|---|
| `$palettes` | `styles/_palettes.scss` | One Sass map per theme with its light and dark colours; an `@each` loop writes `:root[data-palette='…']` (light) and the dark rules, which win in dark mode the same way as in `_tokens.scss` |
| `PALETTES`, `loadPalette()`, `savePalette()`, `applyPalette()` | `theme/palette.ts` | The list in the author's order with each theme's whole palette; reads, saves (`localStorage 'stubbi-palette'`) and applies the choice |
| `usePalette()` | `theme/usePalette.ts` | The hook for the control; follows a choice made in another tab (`storage` event) |
| `PaletteChoice` | `components/PaletteChoice/` | Seven round swatches on one line under *Theme* in the account menu, each the theme's whole palette as stripes (`paletteStripes()`), the chosen one ringed and named underneath; radio buttons with the names for screen readers and as tooltips. The menu scrolls on a very short screen |
| `theme-init.js` | `public/` | Applies the saved theme before the page is drawn, with its own copy of the ids (a test keeps the two lists equal) |

```mermaid
flowchart LR
    pick["PaletteChoice in the<br/>account menu"] --> save["savePalette():<br/>localStorage 'stubbi-palette'"] & apply["applyPalette():<br/>data-palette on &lt;html&gt;"]
    load["Page load:<br/>public/theme-init.js"] --> apply
    apply --> css["_palettes.scss sets the<br/>theme's tokens"]
    theme["data-theme / the computer's<br/>light or dark setting"] --> css
```

- **What a theme changes:** the backgrounds (page, cards, sidebar, the subtle and hover areas), the borders, the accent (buttons, links, the selected item, *New ticket*, the login panel) and the tint at the top. Text, the status badges and the chart colours stay, so they keep their meaning. `--color-on-new-ticket` lets a theme give *New ticket* its own text colour (e.g. white on Dusk Harbor's red).
- **Contrast:** every theme was checked in both modes with a script (WCAG AA): text and faint text on every background and on the top tint at least 4.5:1, links at least 4.5:1, text on buttons, *New ticket* and the login panel at least 4.5:1, form fields' edges at least 3:1. Where a palette's colour fell short, a slightly deeper shade is used.
- **Adding a theme:** add its light and dark colours to `$palettes`, an entry to `PALETTES` and its id to `theme-init.js`, and check its pairs again. A component needs nothing extra as long as it uses the named colour tokens.

### Sortable tables

Every table sorts the same way: click a column heading to sort by it, click it again to turn the order around. The sort lives in the address (`?sort=email&order=desc`) like the filters, so a reload, the back button and a shared link keep it. Three small pieces make this reusable:

| Piece | Where | What it does |
|---|---|---|
| `defineSort(fields, defaults)` | `shared/src/sorting.ts` | Describes one list's sortable columns and its default sort, e.g. `TICKET_SORT`, `USER_SORT`, `CATEGORY_SORT`. `sortQueryFields()` turns it into the API's `sort` and `order` query fields (anything else: `400`) |
| `Table` with `{ label, sortKey }` columns | `frontend/src/components/Table` | Draws a sortable heading as a button with an arrow and `aria-sort`; `nextSort()` decides the next sort |
| `useUrlSort`, `readSort`, `sortForApi`, `sortRows`, `skipReloadOnSort` | `frontend/src/lists/sorting.ts` | Read and write the sort in the address, send it to the API, or sort a list that is already loaded whole |

```mermaid
flowchart LR
    click["Click on a heading"] --> hook["useUrlSort:<br/>nextSort, write ?sort=&order="]
    hook --> url["Address changes"]
    url --> server{"Long list?"}
    server -- "yes: paginated" --> loader["Loader: readSort + sortForApi"] --> api["API: sortQueryFields,<br/>ORDER BY …, id"]
    server -- "no: loaded whole" --> rows["Page: sortRows<br/>(route: skipReloadOnSort)"]
```

**Making another table sortable:**

1. In `shared/`, describe its columns: `export const THING_SORT = defineSort(['name', 'createdAt'], { sort: 'name', order: 'asc' })`.
2. Give the table's columns a `sortKey` from those fields, and pass `const { sort, onSort } = useUrlSort(THING_SORT)` to `<Table sort={sort} onSort={onSort}>`.
3. Then either:
   - **sorted by the API** (long, paginated lists): add `...sortQueryFields(THING_SORT)` to the list's query schema, map each field to a Prisma `orderBy` in the service (the id as tie-breaker), and send `...sortForApi(readSort(params, THING_SORT), THING_SORT)` from the loader; or
   - **sorted on the page** (short lists the API sends whole): `sortRows(rows, sort, { name: (row) => row.name, … })`, and `shouldRevalidate: skipReloadOnSort` on the route, so a new sort doesn't load the list again.

Sorted by the API today: tickets, users and the audit log (*When*, *Done by*, *Action*; its other two columns are put together from several tables). Sorted on the page: categories. The ticket list's *Assignees* column is the one sort the database can't do (it sorts by the first of several related names), so the tickets service sorts the matching ids itself and then loads only the requested page (`listByAssignees`).

### Accessibility

The target is WCAG 2.1 AA ([vision §10](vision-and-features.md#10-non-functional-requirements)), in both themes and from 360 px wide. Contrast rules are under *Styling* above. A few patterns are shared, so new pages get them by following them:

| Pattern | Where | Rule |
|---|---|---|
| Page title | `handle: { title }` on each route in `router.tsx`; `usePageTitle()` in `AppLayout.tsx` | Every page has its own browser-tab title, "Tickets · Stubbi". A new route gets a `handle.title` |
| Skip link | `AppLayout.tsx` | *Skip to main content* is the first stop for Tab; `<main tabIndex={-1}>` takes the focus |
| Labelled fields with errors | `TextField`, `Select`, `TextArea`, `PasswordField`, `FileInput`, `MarkdownEditor` | A `<label>` for every field. An error sets `aria-invalid` and is linked with `aria-describedby`. A form-wide error is a `FormError` (`role="alert"`) |
| Focus on the first error | `forms/useFocusFirstError.ts` | A form whose action can return `fieldErrors` calls `useFocusFirstError(formRef, result?.fieldErrors)`. After a send with errors, the focus moves to the first field with `aria-invalid="true"` |
| Live regions | `NotificationBell` (new notifications), `LineChart` (the picked step), the SLA page ("saved"), `ArticleSuggestions` | A `role="status"` element is **always on the page**, empty while there is nothing to say. Screen readers often miss a region that appears together with its text |
| Icon-only buttons | Top bar (menu, bell), the drawer's close button, Markdown toolbar, picture viewer | `aria-label`, and an icon marked `aria-hidden`. When a button has visible text, its name starts with that text (*Take it: #12 …*), so voice control works |
| Toggle buttons | Markdown editor's *Write* / *Preview* | Buttons with `aria-pressed`, not ARIA tabs (which would also need arrow keys and tab panels) |
| Headings | Pages: one `<h1>`, then `<h2>` sections. Markdown | Headings written in a comment become `<h4>`–`<h6>`. In a help article (`<Markdown isArticle>`) they start at `<h2>` |
| Charts | `BarList`, `ColumnChart`, `LineChart` | Every number is also text: printed, or in *Show as a table* |
| Wide content | `Table` | Scrolls sideways inside its own focusable region; the page itself never does at 360 px |

## 7. Domain model

```mermaid
erDiagram
    USER ||--o{ REFRESH_TOKEN : "has"
    USER ||--o{ RECOVERY_CODE : "has"
    USER ||--o{ LOGIN_CHALLENGE : "is logging in with"
    USER ||--o{ PASSWORD_TOKEN : "may set a password with"
    USER ||--o{ TICKET : "requests"
    USER ||--o{ TICKET : "creates"
    TICKET ||--o{ TICKET_ASSIGNEE : "has"
    USER ||--o{ TICKET_ASSIGNEE : "is assigned"
    GROUP ||--o{ GROUP_MEMBER : "has"
    USER ||--o{ GROUP_MEMBER : "belongs to"
    GROUP ||--o{ GROUP_JOIN_REQUEST : "receives"
    USER ||--o{ GROUP_JOIN_REQUEST : "asks"
    TICKET ||--o{ TICKET_GROUP : "has"
    GROUP ||--o{ TICKET_GROUP : "is assigned"
    GROUP |o--o{ CATEGORY : "gets new tickets of"
    TICKET ||--o{ TICKET_OUTCOME_MEMBER : "was resolved or closed with"
    USER ||--o{ TICKET_OUTCOME_MEMBER : "was on"
    CATEGORY ||--o{ TICKET : "classifies"
    CATEGORY ||--o{ CATEGORY_SLA_TARGET : "may have its own SLA times"
    TICKET ||--o{ COMMENT : "has"
    USER ||--o{ COMMENT : "writes"
    TICKET ||--o{ ATTACHMENT : "has"
    COMMENT |o--o{ ATTACHMENT : "includes"
    USER ||--o{ ATTACHMENT : "uploads"
    TICKET ||--o{ TICKET_EVENT : "records"
    USER |o--o{ TICKET_EVENT : "performs"
    COMMENT |o--o| TICKET_EVENT : "explains"
    USER ||--o{ NOTIFICATION : "receives"
    USER |o--o{ NOTIFICATION : "caused"
    TICKET ||--o{ NOTIFICATION : "is about"
    USER |o--o{ AUDIT_LOG : "performs"
    CATEGORY ||--o{ ARTICLE : "groups"
    USER ||--o{ ARTICLE : "writes, last edits"

    USER {
        int id PK
        string email UK
        string passwordHash "Argon2id"
        string fullName
        enum role "REQUESTER, SUPPORT, ADMIN"
        boolean isActive
        boolean mustChangePassword
        boolean emailNotifications "notification emails on or off"
        string totpSecret "nullable, encrypted (ADR-010)"
        datetime totpEnabledAt "nullable: two-factor login on since"
        int totpLastStep "nullable: no code works twice"
        datetime createdAt
        datetime updatedAt
    }
    RECOVERY_CODE {
        int id PK
        int userId FK
        string codeHash "SHA-256"
        datetime usedAt "nullable"
        datetime createdAt
    }
    LOGIN_CHALLENGE {
        int id PK
        string tokenHash UK "SHA-256 of the cookie value"
        int userId FK
        int attempts "wrong codes so far, at most 5"
        datetime expiresAt "5 minutes"
        datetime createdAt
    }
    REFRESH_TOKEN {
        int id PK
        int userId FK
        string familyId "one per login"
        string tokenHash UK "SHA-256 of the cookie value"
        datetime expiresAt
        datetime usedAt "nullable, set when rotated"
        datetime revokedAt "nullable"
        datetime createdAt
    }
    CATEGORY {
        int id PK
        string name UK
        boolean isActive
        int teamId FK "nullable: the group its new tickets go to"
        datetime createdAt
        datetime updatedAt
    }
    TICKET {
        int id PK "the ticket number"
        string title
        text description
        enum status "NEW, IN_PROGRESS, WAITING_ON_REQUESTER, RESOLVED, CLOSED"
        enum priority "LOW, MEDIUM, HIGH, URGENT"
        enum closeReason "DUPLICATE, INVALID, CANCELLED, nullable"
        int categoryId FK
        int requesterId FK
        int createdById FK
        datetime responseDueAt "SLA"
        datetime resolutionDueAt "SLA"
        datetime firstRespondedAt "nullable"
        int rating "1-5, nullable"
        string ratingComment "nullable"
        datetime ratedAt "nullable"
        datetime resolvedAt "nullable"
        datetime closedAt "nullable"
        datetime createdAt
        datetime updatedAt
    }
    COMMENT {
        int id PK
        int ticketId FK
        int authorId FK
        text body
        boolean isInternal
        datetime createdAt
    }
    ATTACHMENT {
        int id PK
        int ticketId FK
        int commentId FK "nullable"
        int uploadedById FK
        string fileName
        string mimeType
        int sizeBytes
        string storageKey "random file name on disk"
        datetime createdAt
    }
    TICKET_ASSIGNEE {
        int ticketId PK, FK
        int userId PK, FK "a Support or Admin user"
        datetime assignedAt
    }
    GROUP {
        int id PK
        string name UK
        boolean isActive
        datetime createdAt
        datetime updatedAt
    }
    GROUP_MEMBER {
        int groupId PK, FK
        int userId PK, FK "a Support or Admin user"
        datetime addedAt
    }
    GROUP_JOIN_REQUEST {
        int id PK
        int groupId FK
        int userId FK "only open requests are stored"
        datetime createdAt
    }
    TICKET_GROUP {
        int ticketId PK, FK
        int groupId PK, FK "its current members count as assignees"
        datetime assignedAt
    }
    TICKET_OUTCOME_MEMBER {
        int ticketId PK, FK
        int userId PK, FK "assigned personally or through a group at that moment"
        enum outcome PK "RESOLVED, CLOSED"
        datetime recordedAt "the first time, for a ticket resolved again"
    }
    TICKET_EVENT {
        int id PK
        int ticketId FK
        int actorId FK "null when done by the system"
        enum type "CREATED, STATUS_CHANGED, ASSIGNEES_CHANGED, RATED, ..."
        json details "old and new values"
        int commentId FK "nullable: the note written with a status change"
        datetime createdAt
    }
    NOTIFICATION {
        int id PK
        int userId FK
        int ticketId FK
        int actorId FK "null when done by the system"
        enum type "TICKET_CREATED, ASSIGNED, COMMENT, STATUS_CHANGED, MENTION"
        string message "the whole sentence, as written then"
        datetime readAt "null until read"
        datetime createdAt
    }
    AUDIT_LOG {
        int id PK
        int actorId FK "nullable"
        string action "e.g. USER_DEACTIVATED"
        string entityType
        int entityId
        json details "nullable"
        datetime createdAt
    }
    SLA_TARGET {
        enum priority PK
        int responseMinutes
        int resolutionMinutes
        datetime updatedAt
    }
    CATEGORY_SLA_TARGET {
        int categoryId PK, FK
        enum priority PK
        int responseMinutes
        int resolutionMinutes
        datetime updatedAt
    }
    ARTICLE {
        int id PK
        string title
        string body "Markdown"
        int categoryId FK
        boolean isPublished "false = draft"
        boolean isInternal "only for Support and Admin"
        int createdById FK
        int updatedById FK
        datetime createdAt
        datetime updatedAt
    }
```

Tables are added step by step, so each migration stays small:

| Step | Tables / columns |
|---|---|
| 3 | `User`, `RefreshToken` |
| 4 | `Category`, `AuditLog` |
| 5 | `Ticket` (without SLA columns), `TicketEvent`, `Comment` (some status changes require a note, so comments arrive here; Step 6 adds the open conversation) |
| 6 | `Attachment` |
| After 6 | `TicketAssignee` (several assignees; replaces the column `Ticket.assigneeId`), the history type `ASSIGNEES_CHANGED`; `Group`, `GroupMember`, `GroupJoinRequest`, `TicketGroup` (groups); `TicketOutcomeMember` (profile statistics) |
| 7 | `Notification`, and the user column `emailNotifications` |
| 8 | No new tables: indexes on `Ticket.resolvedAt` and `Ticket.closedAt` for the reports |
| 9 | `SlaTarget`, and the ticket columns `responseDueAt`, `resolutionDueAt`, `firstRespondedAt`; `Article`, and the full-text search indexes on tickets, comments and articles (see *Full-text search*); the ticket columns `rating` (with a database check for 1 to 5), `ratingComment`, `ratedAt` and the history type `RATED`; the category column `teamId` (team queues); the user columns `totpSecret`, `totpEnabledAt`, `totpLastStep` and the tables `RecoveryCode` and `LoginChallenge` (two-factor login) |
| 10 | No new tables: indexes on `Comment(authorId, isInternal)` and `TicketEvent(actorId)` for the profile statistics (see *Performance*) |
| 12 | `PasswordToken` and the enum `PasswordTokenKind` (`NEW_ACCOUNT`, `ADMIN_RESET`, `FORGOTTEN`): emailed one-time links to choose a password, stored as SHA-256 hashes with expiry, `usedAt`, `voidedAt` and who sent them (ADR-012) |
| 12 | `CategorySlaTarget`: a category's own SLA table, one row per priority, key `categoryId` + `priority`, deleted with its category (ADR-013) |

## 8. Authentication & authorization

Tokens: [ADR-006](adr/006-authentication.md). Roles and authorization: [ADR-007](adr/007-roles-and-authorization.md). Passwords set through emailed one-time links: [ADR-012](adr/012-password-links-by-email.md) (`password-links.service.ts`; the pages `/forgot-password` and `/set-password`, which read the token after `#` and keep it while the form is sent).

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant W as Frontend
    participant A as Backend /api/auth
    participant DB as PostgreSQL

    U->>W: Enter email and password
    W->>A: POST /api/auth/login
    A->>DB: Find the active user, verify the password with Argon2id
    A->>DB: Store the hash of refresh token R1 (new family)
    A-->>W: accessToken (JWT, 10 minutes) and cookie stubbi_refresh = R1
    Note over W: The access token lives in memory only
    W->>A: GET /api/tickets with an Authorization Bearer header
    A->>A: Check signature, expiry, issuer and audience
    A-->>W: 401 once the access token has expired
    W->>A: POST /api/auth/refresh (cookie R1)
    A->>DB: Mark R1 used, store R2 in the same family
    A-->>W: New accessToken and cookie stubbi_refresh = R2
    Note over A,DB: A used token presented again revokes the whole family
    U->>W: Log out
    W->>A: POST /api/auth/logout
    A->>DB: Revoke the family
    A-->>W: Clear the cookie
```

**Two tokens.** The short-lived **access token** is a JWT (signed with HS256 via `jose`) that the frontend keeps in memory and sends as `Authorization: Bearer`. The long-lived **refresh token** is a random value in an httpOnly cookie limited to `/api/auth`; only its hash is stored, it is rotated on every use, and reusing an old one revokes that whole login.

**Three checks on every request:**

1. `requireAuth` verifies the access token (signature, expiry, issuer, audience) and puts the user's ID and role on the request. No database lookup.
2. `requireRole(...)` compares the role in the token with the roles the endpoint allows.
3. The service checks the specific record, e.g. a requester only sees their own tickets. These rules mirror the [permissions matrix](vision-and-features.md#8-permissions-matrix) and are covered by table-driven tests.

**Forced password change.** While a user's token says `mustChangePassword`, only `me`, `password` and `logout` are allowed; everything else answers `403 PASSWORD_CHANGE_REQUIRED`.

### Two-factor login (Step 9)

[ADR-010](adr/010-two-factor-login.md). With two-factor login on, the password alone gives no tokens, only a short-lived challenge for the code step:

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant A as API /api/auth
    participant DB as PostgreSQL

    B->>A: POST /login (email, password)
    A->>DB: Check the password (as above)
    alt Two-factor login is off (a requester)
        A-->>B: Access token + refresh cookie, as above
    else It is on
        A->>DB: Store the hash of a new login challenge (5 minutes)
        A-->>B: twoFactorRequired + challenge cookie (httpOnly, Path=/api/auth)
        B->>A: POST /login/code (6-digit code, or a recovery code)
        A->>DB: Challenge valid, fewer than 5 tries? Code right and not used before?
        A-->>B: Access token + refresh cookie, as above
    end
```

- **The codes** (`lib/totp.ts`): TOTP from RFC 6238, an HMAC-SHA1 of the current 30-second step with a 20-byte secret, cut to 6 digits, with `node:crypto` only. The step before and after are accepted too (±30 s of clock drift), but never a step at or before the last one used (`totpLastStep`): no code works twice. Tested against the RFC's own test values.
- **The secret** is stored encrypted with AES-256-GCM (`lib/secret-box.ts`) under `TOTP_ENCRYPTION_KEY` (64 hex characters in `.env`, checked at startup), so a copy of the database alone can't make codes. The key belongs in the same backup as the database: without it every secret is unreadable.
- **Claiming a code** is a conditional update (`totpLastStep` lower than the new step; a recovery code's `usedAt` still empty), so two requests at once can't use the same code. The challenge counts its tries the same way (at most 5).
- **Forced setup.** The access token carries `mustSetUpTwoFactor` for a Support or Admin account without it. `requirePasswordChanged` (on every route but the auth ones) then answers `403 TWO_FACTOR_SETUP_REQUIRED`; the setup routes use `requireNewPassword` only. After the first code the page calls `POST /api/auth/refresh`, whose new token no longer has the flag. The frontend's guard sends such a person to `/two-factor/setup` before any other page.
- **Recovery codes** are 10 random Base32 values (50 bits each) per person, stored as SHA-256 hashes like refresh tokens; each works once in place of the app's code.
- **An admin's reset** deletes the secret, the recovery codes and open challenges and revokes every refresh token of that person.

**Revocation.** Logout, deactivation, a role change and a password change revoke refresh tokens immediately, so the user cannot continue past their current access token, which expires within 10 minutes. A password change revokes **every** login of that user, the caller's own included, and hands the caller a brand-new refresh token, so nothing issued before the change survives it.

**Measuring the race window.** A refresh token records when it was *first* exchanged, and that time is never moved. Repeating a token inside the 10-second window is treated as two browser tabs refreshing at once; after the window, the same token being presented again revokes the whole login.

## 9. Live updates

```mermaid
sequenceDiagram
    participant R as Requester browser
    participant A as Backend
    participant S as Support browser

    R->>A: GET /api/notifications/stream with the access token (fetch, stays open)
    S->>A: POST /api/tickets/1042/comments
    A->>A: Save the comment, publish ticket.commented and ticket.changed
    A-->>R: event ticket.changed for ticket 1042
    A-->>S: event ticket.changed for ticket 1042
    A->>A: notifications module stores a Notification for the requester
    A-->>R: event notification
    R->>A: The page's loaders fetch GET /api/tickets/1042 and the bell again
    Note over R,A: After 10 minutes at most the access token expires
    A-->>R: The server ends the stream
    R->>A: POST /api/auth/refresh, then the stream again and one reload
```

- Events only carry IDs. Data is always fetched through the normal endpoints, which check permissions.
- **Server:** `notifications.stream.ts` keeps the open responses in memory, with the person and role each belongs to. `ticket.changed` goes to everyone who may see the ticket (Support, Admin, its requester); `notification` to the person notified. A comment line every 25 seconds keeps idle connections alive.
- **Browser:** `api/liveUpdates.ts` opens the stream through the normal API client (so the token is sent, and refreshed when needed), splits the text into events and connects again whenever the stream ends, waiting longer each time while the server can't be reached. It stops when the login is over. `useLiveUpdates` in the layout turns events into `revalidate()`, but only events that concern the page shown: a notification always (the bell), a changed ticket only on the ticket list and on that ticket's page. Otherwise every change would make every Support user's browser reload whatever page it shows. While a form is being sent or a page is opening, the reload waits until that is done: React Router drops the redirect of a form ("Take it" opens the ticket) when a reload starts while the form is on its way, and it reloads the page's data after a form anyway.
- **Only the visible tab listens.** Browsers allow about six connections to one site over HTTP/1.1, and every stream holds one for as long as it is open; streams in background tabs would leave none for the tab in front. A tab hangs up when it is hidden and, when it is shown again, connects and loads its data once to catch up.
- **Why the stream ends with the token:** a deactivated account or a changed role then loses or changes its stream within the same 10 minutes as the rest of the API ([ADR-006](adr/006-authentication.md)).
- On shutdown the server ends all streams first; otherwise it would wait for them forever.
- A stream is taken off the list **before** its response is ended. Node.js treats writing to an ended response as an error that stops the process, so no event may still be on its way to it.

## 10. Deployment view

See [ADR-008](adr/008-docker-deployment.md).

```mermaid
flowchart LR
    browser["Browser on the laptop"]

    subgraph compose["compose.prod.yaml"]
        frontend["frontend<br/>nginx: built React app, proxies /api"]
        backend["backend<br/>runs migrations, loads the demo data<br/>into an empty database, then node src/server.ts"]
        db[("db<br/>PostgreSQL 18")]
        mailpit["mailpit<br/>web UI shows sent emails"]
        pgdata[("volume pgdata")]
        uploads[("volume uploads")]
    end

    browser -->|"http://localhost:8080"| frontend
    frontend -->|"/api"| backend
    backend --> db
    backend --> mailpit
    db --- pgdata
    backend --- uploads
```

**Emails (Step 7)** are handed to Mailpit, which shows them in a web page instead of delivering them: http://localhost:8025 in development, http://localhost:8026 in the demo (so both can run side by side). The page has no login, so its ports are only opened on the computer itself (`127.0.0.1`), not to the network. The backend finds it through `SMTP_HOST` and `SMTP_PORT`; `MAIL_FROM` is the sender shown. A real mail server would additionally need a login and encryption in `lib/mailer.ts`.

**Starting (Step 11):** one command, `docker compose -f compose.prod.yaml up --build -d`, builds and starts everything. The containers start in order through health checks (`db` → `backend` → `frontend`). On every start the backend applies pending migrations (`prisma migrate deploy`) and runs the demo seed with `--if-empty`: the first start loads the demo company into the empty database, later starts keep their data. `npm`'s update check is switched off in the image, because it would ask the internet on every start.

**Offline:** the demo needs the internet only to build the images. The page loads nothing from other sites (the Content-Security-Policy allows only `'self'`), and the backend calls nothing outside Docker. `docker/offline-check.yaml` proves it: added to the start command, it puts `db`, `backend` and `mailpit` on an internal Docker network without a way to the internet, and only `frontend` also on the normal one, so its port can still be opened.

**Backup and restore (Step 11):** `npm run demo:backup` and `npm run demo:restore -- <folder>` (`scripts/`) run `docker compose` from Node.js, so they work the same on every system.

```mermaid
flowchart LR
    subgraph backup["npm run demo:backup"]
        dump["db: pg_dump -Fc"] --> dbfile["backups/stubbi-…/database.dump"]
        pack["backend image: tar of the uploads volume"] --> tarfile["backups/stubbi-…/uploads.tar"]
    end
    subgraph restore["npm run demo:restore -- folder"]
        direction TB
        stop["stop backend"] --> drop["db: drop and recreate the public schema"]
        drop --> load["db: pg_restore, one transaction"]
        load --> files["empty the uploads volume, unpack uploads.tar"]
        files --> start["start backend: migrations newer than the backup"]
    end
```

- The database dump comes from `pg_dump` in the `db` container, in its compact custom format. The uploads are packed by a short-lived container of the backend image that mounts the same `uploads` volume, so this works whether or not the backend is running.
- A restore stops the backend first, so nobody writes meanwhile. It empties the whole `public` schema instead of only the tables in the dump: a table that a newer migration added would otherwise survive, and the migrations would fail to create it again. If a step fails, the backend stays stopped: started on an empty database, it would load the demo data (`--if-empty`) and hide the failure.
- A backup taken while people work is consistent within the database; a file uploaded in the same moment may be in one part and not in the other. For the demo this is fine.

In development, only `db` and `mailpit` run in Docker (`compose.yaml`). The backend runs with `node --watch`, and the frontend with the Vite dev server, which proxies `/api` to the backend.

**Uploaded files (Step 6)** are stored in the folder `UPLOAD_DIR`. In development that is `backend/uploads` (ignored by git and Docker); in the demo it is the `uploads` volume at `/app/backend/uploads`, so files survive rebuilding the containers. nginx accepts request bodies up to 55 MB (5 files of 10 MB plus the form fields). The tests write their files to the system's temporary folder.

## 11. Testing strategy

```mermaid
flowchart TB
    e2e["End-to-end: Playwright<br/>main scenarios per role in a real browser"]
    integration["Integration: Vitest + fetch<br/>real HTTP requests to the backend with a test database"]
    component["Component: Vitest + React Testing Library<br/>forms, tables, route protection"]
    unit["Unit: Vitest<br/>status machine, policies, SLA calculation, schemas"]
    e2e --- integration --- component --- unit
```

- **Unit tests** cover pure logic: which status transitions are allowed, who may do what, how due dates are calculated.
- **Integration tests** start the Express app on a random port and call it with `fetch` against the `stubbi_test` database. They cover every endpoint's success path and its `400`/`401`/`403`/`404`/`409` cases.
- **Component tests** render pages and components in jsdom.
- **End-to-end tests** run the whole app in a browser for the key journeys: requester submits a ticket, support resolves it, requester confirms. Since two-factor login, Support and Admin log in with a code: the tests make it with the backend's `lib/totp.ts`. Because a code works only once, each test uses staff accounts of its own (two-factor login set up through the API, unique names); global setup logs the demo admin in once and hands its token to the tests for creating accounts.
- **Coverage** (`npm run test:coverage`, Step 10): a summary per workspace, and a web page in each workspace's `coverage/index.html` that marks every line no test runs. The tests, their helpers and generated code don't count. On 2026-11-22: backend 96 % of lines (89 % of branches), frontend 94 % (88 %), shared 90 % (84 %); shared's schemas are mostly checked by the backend's and frontend's tests, which this per-workspace number doesn't see. Not covered on purpose: start-up code (`server.ts`, `main.tsx`) and logging when something unexpected fails. CI doesn't enforce a minimum: a number to reach invites tests that only touch lines.
- CI runs **every test layer** on every pull request and push to `main`, in two parallel GitHub Actions jobs: *checks* (format, lint, typecheck, unit/component/integration tests, build) and *e2e* (Playwright in Chromium against the dev servers and a PostgreSQL service; the HTML report is uploaded when a test fails).

## 12. Security considerations

| Threat (OWASP-oriented) | Mitigation |
|---|---|
| Broken access control | Role middleware plus record-level policies in services; `404` for records a user may not see; tests for each rule |
| Weak password storage | Argon2id via `node:crypto` with OWASP parameters |
| Credential stuffing / brute force | Rate limiting of failed logins per IP and per email, with a separate counter for the code step; successful logins don't count. The backend trusts exactly one proxy (nginx in the demo, Vite in development) for the browser's address, so "per IP" means per visitor, not one counter for everybody. Equal response time for unknown emails |
| Stolen or guessed staff password | Two-factor login (TOTP) required for Support and Admin: a code from their phone too, 5 tries per password, no code twice; secrets encrypted in the database ([ADR-010](adr/010-two-factor-login.md)) |
| Token theft | The refresh token is a random 256-bit value in an httpOnly cookie, stored only as a hash, rotated on every use, with family-wide revocation when a used token reappears. The access token lives 10 minutes and is never written to storage |
| CSRF | The access token travels in a header, which browsers never attach by themselves. The refresh cookie is `SameSite=Strict` and limited to `/api/auth`, and those endpoints also check the `Origin` header. No CORS |
| Injection | Zod validation on every input; Prisma parameterises all queries; `$queryRaw` only with tagged templates |
| XSS | React escapes output; Markdown is rendered by `react-markdown` without raw HTML and without images from other sites; in the demo nginx sends a strict Content-Security-Policy with the app (see *Security headers* below), and `helmet` sends one with the API's responses |
| Malicious uploads | Size limit, MIME allow-list, random storage file names, downloads sent with `Content-Disposition: attachment` after a permission check |
| Security misconfiguration | `helmet` headers on the API, nginx security headers on the app, validated config, generic `500` messages. Real secrets only in `.env` (never committed); the committed ones (`.env.example`, the defaults in `compose.prod.yaml`) are public, so everything that uses them is reachable from the same computer only: the backend listens on `127.0.0.1` (`HOST`), and Docker publishes the demo (`127.0.0.1:8080`) and the development database (`127.0.0.1:5432`) on the local address only. Opening it to the network (`HOST=0.0.0.0`, other port bindings) needs secrets of your own first |
| Vulnerable dependencies | Minimal dependency policy, `npm audit --audit-level=high` in CI (the *checks* job fails on a known high or critical vulnerability), lockfile committed |
| Repudiation | Immutable `TicketEvent` history and `AuditLog` for admin actions, which admins read on the *Audit log* page (F-28); no endpoint changes or deletes an entry |

### Security headers and Content-Security-Policy

A **Content-Security-Policy (CSP)** is a response header that tells the browser where a page may load scripts, styles, images and data from. If some HTML ever got into a page despite React's escaping (XSS), the browser would still refuse to run an inline `<script>`, an `onclick="…"` attribute or `eval`, and would refuse to send data to another site.

Two servers send headers, each for what it serves:

```mermaid
flowchart LR
    browser["Browser"]
    subgraph demo["Demo (compose.prod.yaml)"]
        nginx["nginx<br/>index.html, /assets/*<br/>+ security-headers.conf"]
        api["backend (Express)<br/>/api/*<br/>+ helmet()"]
    end
    browser -->|"page, scripts, styles"| nginx
    browser -->|"/api"| nginx
    nginx -->|"proxy /api"| api
```

- **The app (nginx)**: `docker/security-headers.conf` is included in each `location` that serves the app, because nginx drops server-level `add_header` lines in a location that has its own (both set `Cache-Control`). Caching: files in `/assets/` have a content hash in their name and may be kept for a year (`immutable`); every other file (`index.html`, `theme-init.js`) keeps its name across builds and is sent with `Cache-Control: no-cache`, so the browser checks for a newer version on each load (a `304` when nothing changed) instead of guessing and showing an old one after a rebuild. The policy:

  | Directive | Value | Why |
  |---|---|---|
  | `default-src`, `script-src`, `style-src`, `font-src`, `connect-src` | `'self'` | Everything comes from Stubbi itself: no CDN, no external fonts; the API and the live notifications are on the same origin |
  | `img-src` | `'self' blob:` | Pictures in tickets are shown from `blob:` addresses after an authorised download (`api/attachments.ts`); images from other sites are never loaded anyway (`Markdown.tsx`) |
  | `object-src` | `'none'` | No plugins |
  | `base-uri`, `form-action` | `'self'` | A `<base>` tag or a form can't send people or data elsewhere |
  | `frame-ancestors` | `'none'` | No other site can show Stubbi in a frame (clickjacking) |

  It comes with `X-Content-Type-Options: nosniff` and `Referrer-Policy: same-origin`.
- **The API (helmet)**: `helmet()` in `app.ts` adds its default headers to every `/api` response; nginx passes them through unchanged.

What makes the strict policy possible: the app has no inline scripts (the theme is set by the file `/theme-init.js`, and Vite builds everything else into files), no `dangerouslySetInnerHTML` and no `eval`. React's `style={{…}}` sets styles through the DOM, which `style-src 'self'` allows. Zod would test once whether it may use `new Function`; `frontend/src/zod-config.ts` switches that test off (Zod's `jitless` setting). It runs before anything from `shared` loads, because Zod reads the setting when a schema is created; `zod-version.test.ts` makes sure the frontend and `shared` ask for the same Zod version, so the setting reaches the same copy.

Two more checks keep it that way: `index.html.test.ts` fails if `index.html` gets an inline script, an event attribute or inline styles, and ESLint's `no-eval`, `no-new-func` and `no-implied-eval` rules forbid `eval` in our own code. Neither sees the libraries' code; a new library is checked with the demo build.

The policy applies to the demo only. The Vite dev server adds inline scripts for hot reloading, so development runs without it. It was checked by running the whole end-to-end suite against the demo build with a temporary `report-uri`: after the Zod setting, no page reported a violation.

## 13. Architecture decisions

See the [ADR index](adr/README.md) for all decisions and their alternatives.
