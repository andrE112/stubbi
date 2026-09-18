# Stubbi

**Stubbi** is a web-based ticket management system for organizing, tracking and resolving user support requests. It supports creating, assigning, tracking and resolving tickets, and different user roles have appropriate access and functionality.

It is being built as a diploma thesis project.

## Status

📐 **Architecture proposed; architecture decisions (ADRs) are awaiting the author's review.** See the [roadmap](docs/roadmap.md) for the step-by-step plan and current progress.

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

Setup instructions arrive with the project boilerplate in [Roadmap Step 2](docs/roadmap.md#step-2--boilerplate).
