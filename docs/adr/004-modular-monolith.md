# ADR-004: Modular monolith with a simple layered backend

- **Status:** Accepted
- **Proposed on:** 2026-09-15
- **Decided on:** 2026-09-18

## Context

- One developer who is new to Node.js, a thesis-sized scope, and a demo that runs on a laptop.
- The system has clear functional areas (auth, users, categories, tickets, comments, attachments, notifications, reports) that should not become tangled.
- Ticket changes often need to update several tables together (ticket + history + notification), which is easiest with database transactions in one application.

## Decision

- The backend is **one Express application** (a *monolith*) organised into **feature modules** under `backend/src/modules/<feature>/`.
- Each module has at most three kinds of files:

| Layer | File | Responsibility |
|---|---|---|
| Routes | `<feature>.routes.ts` | HTTP only: define endpoints, apply auth middleware, validate input with shared Zod schemas, call the service, send the response |
| Service | `<feature>.service.ts` | Business rules: permissions on specific records, the status state machine, transactions, emitting events |
| Tests | `<feature>.test.ts` | Tests for the module's service and endpoints |

- **Data access uses the Prisma client directly in services.** There is no extra repository layer: Prisma already is a typed data-access layer, and wrapping it would add code without benefit at this size.
- Cross-cutting code lives outside modules: `middleware/` (authentication, role checks, validation, error handling, request logging) and `lib/` (errors, password hashing, logger, event bus).
- Modules talk to each other only through their **service functions** or **events**. A module never imports another module's routes.
- Side effects such as notifications are triggered by **in-process events** (Node's built-in `EventEmitter`). The tickets module emits `ticket.assigned`, the notifications module listens, so tickets doesn't depend on notifications.

## Consequences

- ✅ One process to run, debug and deploy; transactions are simple.
- ✅ The folder structure mirrors the features in the roadmap, which makes it easy to navigate and describe in the thesis.
- ✅ Only three layers, so it's easy to learn.
- ❌ All modules scale together. Irrelevant at the expected load (see non-functional requirements).
- ❌ Module boundaries depend on discipline, not on separate deployments. Code review and the "no cross-module route imports" rule enforce them.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| Microservices | Network calls, distributed transactions and several deployments; far too complex for one developer and a laptop demo |
| NestJS | A well-structured framework, but it adds decorators, dependency injection and many packages, which is a steep learning curve for a Node.js beginner |
| Controller → Service → Repository layers | The repository layer would only wrap Prisma calls, adding files without adding value |
| Layer-first folders (`controllers/`, `services/`) | Spreads one feature over many folders; feature-first keeps related code together |
