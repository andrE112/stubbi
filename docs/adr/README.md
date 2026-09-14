# Architecture Decision Records

An **Architecture Decision Record (ADR)** is a short document that captures one important decision: the situation, what was decided, what follows from it, and which alternatives were rejected. ADRs explain *why* the system looks the way it does. That is useful for later changes and for the thesis.

## Rules

- One decision per file, named `NNN-short-title.md`, using [the template](000-template.md).
- An ADR is written in the same PR that makes the decision. Merging the PR accepts it.
- Accepted ADRs are not rewritten. If a decision changes, write a new ADR that **supersedes** the old one, and set the old one's status to `Superseded by ADR-NNN`.

## Index

| ADR | Decision | Status |
|---|---|---|
| [001](001-technology-stack.md) | Technology stack | Accepted |
| [002](002-minimal-dependencies.md) | Minimal-dependency policy and own UI components | Accepted |
| [003](003-monorepo-structure.md) | Monorepo with npm workspaces: `frontend`, `backend`, `shared` | Accepted |
| [004](004-modular-monolith.md) | Modular monolith with a simple layered backend | Accepted |
| [005](005-prisma-postgresql.md) | Prisma ORM with PostgreSQL | Accepted |
| [006](006-session-authentication.md) | Session-based authentication with httpOnly cookies | Accepted |
| [007](007-roles-and-authorization.md) | Three roles, admin-created accounts, authorization in the API | Accepted |
| [008](008-docker-deployment.md) | Docker Compose for development and the laptop demo | Accepted |
