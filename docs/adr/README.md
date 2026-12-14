# Architecture Decision Records

An **Architecture Decision Record (ADR)** is a short document that captures one important decision: the situation, what was decided, what follows from it, and which alternatives were rejected. ADRs explain *why* the system looks the way it does. That is useful for later changes and for the thesis.

## Review process

**Only the author accepts or rejects an ADR.** An ADR is written as *Proposed* and stays that way until the author decides.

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
5. **Changing a decision.** Usually a new ADR is proposed; once the author accepts it, the old one's status becomes `Superseded by ADR-NNN`. The author may instead **reopen** an accepted ADR: it's revised in place, goes back to `Proposed`, and gets a *History* table recording the earlier decision. The previous design stays under *Alternatives considered*, and in git history. Until the author decides, the rest of the documentation keeps describing the previously accepted design.

Each ADR is one decision per file, named `NNN-short-title.md`.

## Index

| ADR | Decision | Status |
|---|---|---|
| [001](001-technology-stack.md) | Technology stack | Accepted |
| [002](002-minimal-dependencies.md) | Minimal-dependency policy and own UI components | Accepted |
| [003](003-monorepo-structure.md) | Monorepo with npm workspaces: `frontend`, `backend`, `shared` | Accepted (revised 2026-11-30) |
| [004](004-modular-monolith.md) | Modular monolith with a simple layered backend | Accepted (revised 2026-11-30) |
| [005](005-prisma-postgresql.md) | Prisma ORM with PostgreSQL | Accepted (revised 2026-11-30) |
| [006](006-authentication.md) | Authentication: JWT access tokens with rotating refresh tokens (replaced the earlier session design) | Accepted |
| [007](007-roles-and-authorization.md) | Three roles, admin-created accounts, authorization in the API | Accepted |
| [008](008-docker-deployment.md) | Docker Compose for development and the laptop demo | Accepted |
| [009](009-live-updates.md) | Live updates over Server-Sent Events, read with `fetch` and the access token | Accepted |
| [010](010-two-factor-login.md) | Two-factor login with authenticator-app codes (TOTP): required for Support and Admin, optional for requesters | Accepted |
| [011](011-visual-redesign.md) | A more modern look: new design tokens, Inter, a sidebar layout and own icons | Accepted |
| [012](012-password-links-by-email.md) | Passwords are set through emailed one-time links; admins never see a password; *Forgot your password?* on the login page | Accepted |
| [013](013-sla-per-category.md) | SLA targets per category: a category can have its own table of response and resolution times per priority; the default table covers the rest; a category change recalculates the deadlines | Accepted |
