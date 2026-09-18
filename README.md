# Stubbi

**Stubbi** is a web-based ticket management system for organizing, tracking and resolving user support requests. It supports creating, assigning, tracking and resolving tickets, and different user roles have appropriate access and functionality.

It is being built as a diploma thesis project.

## Status

🧱 **Project skeleton in place (Step 2): frontend, backend, database, Docker demo and CI. Authentication (Step 3) is next.** See the [roadmap](docs/roadmap.md) for the step-by-step plan and current progress.

## Documentation

| Document | Contents |
|---|---|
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

Copy `backend/.env.example` to `backend/.env` (the defaults work with the development database). Then start PostgreSQL in Docker:

```bash
npm run db:up
```

Start the backend and the frontend, each in its own terminal:

```bash
npm run dev:backend
```

```bash
npm run dev:frontend
```

Open http://localhost:5173. The home page should say **API healthy**.

### Checks

| Command | What it does |
|---|---|
| `npm run lint` | ESLint over the whole repository |
| `npm run format:check` | Prettier formatting check (`npm run format` fixes it) |
| `npm run typecheck` | TypeScript type check of all workspaces |
| `npm test` | Unit, component and integration tests (needs `npm run db:up`) |
| `npm run test:e2e` | End-to-end tests in a real browser; run `npx playwright install chromium` once first |

CI runs format, lint, typecheck, tests and the frontend build on every pull request.

### Laptop demo (production-like)

Build and start the whole app (database, backend and nginx serving the built frontend) in Docker:

```bash
docker compose -f compose.prod.yaml up --build -d
```

Open http://localhost:8080. Stop it with `docker compose -f compose.prod.yaml down`. The demo uses its own database volume, separate from development.

### Repository layout

```text
frontend/   React app (Vite, React Router, SCSS)
backend/    Express API (Prisma, PostgreSQL)
shared/     Zod schemas and types used by both
docker/     Dockerfiles, nginx config, database init script
e2e/        Playwright end-to-end tests
docs/       Documentation and architecture decisions
```
