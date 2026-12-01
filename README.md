# Stubbi

**Stubbi** is a web-based ticket management system for organizing, tracking and resolving user support requests. It supports creating, assigning, tracking and resolving tickets, and different user roles have appropriate access and functionality.

It is being built as a diploma thesis project.

## Status

💬 **All steps (0–12) are complete: the full ticket system (lifecycle, conversation with files and internal notes, live and email notifications, dashboards and reports, SLA deadlines, team queues, knowledge base, satisfaction ratings, two-factor login), hardened with end-to-end tests, security, accessibility and performance reviews. The laptop demo starts with one command, loads its demo company, works offline and can be backed up and restored; the [user guide](docs/user-guide.md) and the [operations guide](docs/operations-guide.md) are written and the docs were checked against the code. Step 12 gave it a more modern look ([ADR-011](docs/adr/011-visual-redesign.md)): a sidebar, the Inter font, an indigo accent, a two-column ticket page and filters that apply at once; since then, lists that grow while scrolling and seven colour themes to choose from.** See the [roadmap](docs/roadmap.md) for the step-by-step plan and current progress.

## Documentation

| Document | Contents |
|---|---|
| [User guide](docs/user-guide.md) | How to use Stubbi, per role: requester, support, admin |
| [Operations guide](docs/operations-guide.md) | Installing, starting, demo data, backup and restore, troubleshooting |
| [Vision & features](docs/vision-and-features.md) | The idea, roles, ticket lifecycle, SLA, feature catalogue, permissions, non-functional requirements |
| [Architecture](docs/architecture.md) | Architectural style, tech stack and dependencies, diagrams, domain model, authentication, deployment |
| [Architecture decisions](docs/adr/README.md) | Why each major technical decision was made |
| [API conventions](docs/api-conventions.md) | Endpoint, pagination, error and security rules |
| [Roadmap](docs/roadmap.md) | Step-by-step implementation plan with status |
| [Development workflow](docs/development-workflow.md) | Branching, commits, PRs, Definition of Done, use of AI agents and skills |

## Tech stack

React 19.3 + Vite + SCSS · Node.js 24 LTS + Express 5 · PostgreSQL 18 + Prisma · TypeScript throughout · Docker Compose · GitHub Actions

## Getting started

### Prerequisites

- [Node.js 24.21.0 LTS](https://nodejs.org/) (includes npm)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/), running

### Development

```bash
npm install
```

Copy `backend/.env.example` to `backend/.env` (the defaults work with the development database). Then start PostgreSQL and Mailpit in Docker:

```bash
npm run db:up
```

Mailpit catches every email the app sends and shows it at http://localhost:8025; nothing is delivered to a real inbox.

Create the tables (the database migrations), and again whenever new migrations arrive. The first command is for the development database, the second for the `stubbi_test` database the automated tests use:

```bash
npm run db:deploy -w @stubbi/backend
DATABASE_URL=postgresql://stubbi:stubbi@localhost:5432/stubbi_test npm run db:deploy -w @stubbi/backend
```

In PowerShell, run the second one in a terminal of its own as `$env:DATABASE_URL="postgresql://stubbi:stubbi@localhost:5432/stubbi_test"; npm run db:deploy -w @stubbi/backend`, and close that terminal afterwards (the variable would otherwise stay set there).

Start the backend and the frontend, each in its own terminal:

```bash
npm run dev:backend
```

```bash
npm run dev:frontend
```

Create the demo accounts once (safe to repeat; it resets them):

```bash
npm run db:seed -w @stubbi/backend
```

Open http://localhost:5173 and log in. All demo accounts use the password `Stubbi!Demo1`:

| Email | Role | Note |
|---|---|---|
| admin@stubbi.local | Admin | Ada Admin, two-factor login |
| support@stubbi.local | Support | Sam Support, two-factor login |
| requester@stubbi.local | Requester | Rita Requester, must choose a new password on first login |

**Two-factor login** ([ADR-010](docs/adr/010-two-factor-login.md)): after the password, Support and Admin type a code from an authenticator app. For the demo accounts, add this key to any authenticator app (Microsoft Authenticator, Google Authenticator, Aegis…) with *enter a setup key*: `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP` (time-based, 6 digits). It is for the demo only; real accounts get a random key when they set it up. `backend/.env` needs `TOTP_ENCRYPTION_KEY` from `backend/.env.example` (or your own: 64 hexadecimal characters).

After logging in, the home page shows **API healthy**.

### Checks

| Command | What it does |
|---|---|
| `npm run lint` | ESLint over the whole repository |
| `npm run format:check` | Prettier formatting check (`npm run format` fixes it) |
| `npm run typecheck` | TypeScript type check of all workspaces |
| `npm test` | Unit, component and integration tests (needs `npm run db:up`) |
| `npm run test:coverage` | The same tests, plus a coverage report per workspace (`backend/coverage/index.html` etc.) |
| `npm run test:e2e` | End-to-end tests in a real browser; run `npx playwright install chromium` once first |

The end-to-end tests run against the development database and read the notification emails back from Mailpit, so `backend/.env` needs the `SMTP_HOST` lines from `backend/.env.example`. Before they start, the demo accounts are reset to the table above (password `Stubbi!Demo1`); the tests never change them, but work with accounts of their own (`e2e-…@stubbi.local`), which are deleted with their tickets and categories when the run ends.

GitHub Actions runs **everything** on every pull request and every push to `main`, in two parallel jobs:
- **Format, lint, types, tests, build:** `format:check`, `lint`, `typecheck`, all unit, component and integration tests (against a PostgreSQL service), and the frontend build.
- **End-to-end tests (Playwright):** installs Chromium, applies database migrations, starts the backend and frontend dev servers and runs `test:e2e`. If a test fails, the HTML report with traces is attached to the run as the `playwright-report` artifact.

### Laptop demo (production-like)

The [operations guide](docs/operations-guide.md) has the full instructions, a troubleshooting table and a checklist for before a demo.

One command builds and starts the whole app (database, backend and nginx serving the built frontend) in Docker:

```bash
docker compose -f compose.prod.yaml up --build -d
```

On every start the backend applies the database migrations. On the first start, while its database is still empty, it also loads the demo company below; later starts keep whatever is there. The demo has its own database, separate from development.

Open http://localhost:8080 and log in with the accounts above or the demo company's. The demo is reachable from this computer only (`127.0.0.1`), because it uses the example secrets from `compose.prod.yaml`; the same goes for the development database and the backend (`HOST=127.0.0.1`). The emails the demo sends show up in its own Mailpit at http://localhost:8026. Stop it with `docker compose -f compose.prod.yaml down`. Its database and uploaded files are kept in Docker volumes until you remove them with `down -v`.

**Without internet:** the images have to be built once, with internet, on the computer that shows the demo (`docker compose -f compose.prod.yaml build`, or the start command above). After that the demo needs no internet: start it with `docker compose -f compose.prod.yaml up -d` (without `--build`, which may look up the base images online). The page loads nothing from other sites, and the backend asks nothing from the internet. To check this before a demo, start it on a network without a way out (`docker compose -f compose.prod.yaml -f docker/offline-check.yaml up -d`): only nginx can be reached from the computer, the database, backend and Mailpit can't reach the internet. Checked on 2026-11-23: from empty volumes it starts, loads the demo data, and the app works, with every request in the browser going to `localhost:8080`.

#### Demo data: a small company

The demo loads a realistic data set on its first start, instead of empty lists: *Brightwater Logistics*, a made-up logistics company with 25 people, three teams (Service Desk, Network & Infrastructure, Business Applications), 120 tickets from the last 90 days in every status (a few of them overdue, some in the teams' queues, rated solutions, a reopened ticket, internal notes with @-mentions), notifications and 15 knowledge base articles. Three categories have their own SLA times ([ADR-013](docs/adr/013-sla-per-category.md)): *Security* is handled fastest, *Account & access* gets a quick first answer, and *Hardware* has more time to resolve (spare parts); the rest use the default times. The dates are counted back from the moment it is loaded, so load it again shortly before the defence (this replaces everything in the demo database). Every run produces the same tickets.

```bash
docker compose -f compose.prod.yaml exec backend npm run db:seed:demo -- --reset
```

In development: `npm run db:seed:demo -w @stubbi/backend`. The demo data **replaces all data** in the database, so it refuses to run when there are tickets or accounts other than the three demo accounts. Add `--reset` to replace them anyway (`npm run db:seed:demo -w @stubbi/backend -- --reset`); `--if-empty` (what the Docker demo runs on every start) loads it only into an empty database and otherwise does nothing. `--reset` deletes all accounts, tickets, comments, history, uploaded files, notifications, groups, categories, articles and the audit log, and sets the SLA targets back to the demo's (the defaults, plus the three categories' own times). It can't be undone.

The three accounts in the table above exist in the demo data too. Everyone else also has the password `Stubbi!Demo1`, and the staff the same two-factor key:

| Email | Role | Note |
|---|---|---|
| employee@stubbi.local | Requester | Emil Employee, logs in without changing the password; has a question to answer, a solution to confirm and one to rate |
| clara.weiss@brightwater.example | Admin | Clara Weiss, Business Applications |
| lena.hofer@brightwater.example, marco.bianchi@…, priya.nair@…, tom.fischer@…, jonas.berg@… | Support | the rest of the IT team |
| anna.keller@brightwater.example and 14 more | Requester | the other employees |

#### Backup and restore

While the demo runs, back up its database and uploaded files:

```bash
npm run demo:backup
```

This writes a new folder `backups/stubbi-<date>-<time>/` (the time in UTC) with `database.dump` (made by PostgreSQL's `pg_dump`) and `uploads.tar`. The `backups/` folder is ignored by git: a backup holds real data. Restore one with:

```bash
npm run demo:restore -- backups/stubbi-2026-11-23-091542
```

The restore **replaces all data of the demo** (accounts, tickets, uploaded files), so it asks first; add `--yes` to skip the question. It stops the backend, empties the database and loads the dump, replaces the uploaded files, and starts the backend again, which applies any migrations newer than the backup. The scripts are plain Node.js and call `docker compose`, so they work the same in PowerShell, macOS and Linux. They work on the demo (`compose.prod.yaml`) only, not on the development database.

### Repository layout

```text
frontend/   React app (Vite, React Router, SCSS)
backend/    Express API (Prisma, PostgreSQL)
shared/     Zod schemas and types used by both
docker/     Dockerfiles, nginx config and security headers, database init script, offline check
e2e/        Playwright end-to-end tests
scripts/    Backup and restore of the demo (npm run demo:backup / demo:restore)
docs/       Documentation and architecture decisions
```
