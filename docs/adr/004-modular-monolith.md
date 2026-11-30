# ADR-004: Modular monolith with a simple layered backend

- **Status:** Accepted
- **Proposed on:** 2026-11-30
- **Decided on:** 2026-11-30

**History**

| Date | Event |
|---|---|
| 2026-09-15 | First proposed |
| 2026-09-18 | That version was accepted |
| 2026-11-30 | The author reopened this ADR so it describes the code as built: a module may have more kinds of files than routes, service and tests (pure rule files, helpers, live-stream and event files), and the rule for how modules use each other now says what the code does: they read shared tables directly and import each other's service functions and pure rule files. The earlier rule is kept below under *Alternatives considered* and in git history |
| 2026-11-30 | The author accepted the revised version |

## Context

- One developer who is new to Node.js, a thesis-sized scope, and a demo that runs on a laptop.
- The system has clear functional areas (auth, users, categories, tickets, comments, attachments, notifications, reports) that should not become tangled.
- Ticket changes often need to update several tables together (ticket + history + notification), which is easiest with database transactions in one application.

## Decision

- The backend is **one Express application** (a *monolith*) organised into **feature modules** under `backend/src/modules/<feature>/`.
- A module has **two layers**, routes and service, plus the files that keep its rules readable:

| Kind | File | Responsibility |
|---|---|---|
| Routes | `<feature>.routes.ts` | HTTP only: define endpoints, apply auth middleware, validate input with shared Zod schemas, call the service, send the response |
| Service | `<feature>.service.ts` | Business rules: permissions on specific records, transactions, emitting events. A large module may split its service into several files by topic (`auth/two-factor.service.ts`) |
| Pure rules | `<feature>.policy.ts`, and files such as `ticket-status.ts` (the lifecycle table) | Who may do what, and which status changes are allowed, as **pure functions** without database access, so they can be tested with tables of cases |
| Helpers of the service | e.g. `ticket-search.ts` (the full-text part of the ticket search) | One larger piece of the service's work, kept in its own file so the service stays readable |
| Events and streams | `notifications.events.ts`, `notifications.stream.ts` | Only in `notifications`: listeners on the event bus, and the open live-update streams ([ADR-009](009-live-updates.md)) |
| Tests | `<feature>.test.ts`, `<topic>.test.ts` | Tests for the module's rules, service and endpoints |

- **Data access uses the Prisma client directly in services.** There is no extra repository layer: Prisma already is a typed data-access layer, and wrapping it would add code without benefit at this size.
- Cross-cutting code lives outside modules: `middleware/` (authentication, role checks, validation, error handling, request logging) and `lib/` (errors, password hashing, logger, event bus).
- **How modules use each other:**
  - A module may **read** any table directly with Prisma. There is one database and one schema, so a ticket query may include the ticket's requester, category and groups, and the reports may count tickets, without asking those modules for the rows.
  - A module **changes** another module's data only by calling that module's **service functions** or through **events**. Example: when a user's role becomes Requester, `users` calls `recordMembershipChange()` in `groups`.
  - A module may import another module's **service functions** and **pure rule files** (`tickets.policy.ts`, `ticket-status.ts`). Example: `attachments` asks `tickets.policy.ts` whether someone may see a ticket's file.
  - A module never imports another module's **routes**.
- Side effects such as notifications are triggered by **in-process events** (Node's built-in `EventEmitter`). The tickets module emits `ticket.assigned`, the notifications module listens, so tickets doesn't depend on notifications.

## Consequences

- ✅ One process to run, debug and deploy; transactions are simple.
- ✅ The folder structure mirrors the features in the roadmap, which makes it easy to navigate and describe in the thesis.
- ✅ Only two layers, routes and service, so it's easy to learn; the pure rule files are plain functions that can be read and tested on their own.
- ❌ All modules scale together. Irrelevant at the expected load (see non-functional requirements).
- ❌ Module boundaries depend on discipline, not on separate deployments. Code review and the "no cross-module route imports" rule enforce them.
- ❌ Reading other modules' tables directly ties a module to their columns: renaming a column of `User` touches every query that includes it. TypeScript and the generated Prisma client show every such place.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| Microservices | Network calls, distributed transactions and several deployments; far too complex for one developer and a laptop demo |
| NestJS | A well-structured framework, but it adds decorators, dependency injection and many packages, which is a steep learning curve for a Node.js beginner |
| Controller → Service → Repository layers | The repository layer would only wrap Prisma calls, adding files without adding value |
| At most three kinds of files per module, and modules only through each other's services or events (the version accepted on 2026-09-18) | Every module would need small service functions just to hand out rows of its tables, and the permission rules (`tickets.policy.ts`) would have to be called through a service. The rules are pure functions, so sharing them directly is simpler and keeps them in one place |
| Layer-first folders (`controllers/`, `services/`) | Spreads one feature over many folders; feature-first keeps related code together |
