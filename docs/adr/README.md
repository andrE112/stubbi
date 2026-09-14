# Architecture Decision Records

An **Architecture Decision Record (ADR)** is a short document that captures one important decision: the situation, what was decided, what follows from it, and which alternatives were rejected. ADRs explain *why* the system looks the way it does. That is useful for later changes and for the thesis.

## Review process

**Only the author accepts or rejects an ADR.** Claude writes ADRs, but never marks one as accepted on its own.

```mermaid
stateDiagram-v2
    [*] --> Proposed: ADR written
    Proposed --> Proposed: Author asks for changes
    Proposed --> Accepted: Author accepts
    Proposed --> Rejected: Author rejects
    Accepted --> Superseded: A newer accepted ADR replaces it
    Rejected --> [*]
    Superseded --> [*]
```

1. **Proposed.** Every new ADR starts with status `Proposed`, in the PR that needs the decision, using [the template](000-template.md).
2. **Review.** The author reads the ADR and either asks for changes (it stays `Proposed`), accepts it, or rejects it.
3. **Decision.** Only after the author explicitly says so for that ADR is its status changed to `Accepted` or `Rejected`, with the date in *Decided on*. For a rejection, the reason is added. Merging a PR does **not** accept its ADRs.
4. **No building on proposals.** Implementation work that depends on a decision starts only after its ADR is `Accepted`.
5. **Changing a decision.** Accepted ADRs are not rewritten. A new ADR is proposed; once the author accepts it, the old one's status becomes `Superseded by ADR-NNN`.

Each ADR is one decision per file, named `NNN-short-title.md`.

## Index

| ADR | Decision | Status |
|---|---|---|
| [001](001-technology-stack.md) | Technology stack | Proposed |
| [002](002-minimal-dependencies.md) | Minimal-dependency policy and own UI components | Proposed |
| [003](003-monorepo-structure.md) | Monorepo with npm workspaces: `frontend`, `backend`, `shared` | Proposed |
| [004](004-modular-monolith.md) | Modular monolith with a simple layered backend | Proposed |
| [005](005-prisma-postgresql.md) | Prisma ORM with PostgreSQL | Proposed |
| [006](006-session-authentication.md) | Session-based authentication with httpOnly cookies | Proposed |
| [007](007-roles-and-authorization.md) | Three roles, admin-created accounts, authorization in the API | Proposed |
| [008](008-docker-deployment.md) | Docker Compose for development and the laptop demo | Proposed |
