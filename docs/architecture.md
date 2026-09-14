# Stubbi — Architecture

> **Status: target architecture (proposed).** No application code exists yet. The technology choices below are recommendations to confirm in [Roadmap Step 1](roadmap.md#step-1--technology-stack--architecture-skeleton). Once confirmed, each major decision is recorded as an ADR in `docs/adr/`, and from then on this document must match the actual code.

## 1. Architectural style

- **Client–server web app.** A single-page application (SPA) in the browser talks to a REST API over HTTPS, plus a WebSocket channel for realtime updates.
- **Modular monolith backend.** One deployable application, split internally into feature modules with clear boundaries (auth, users, tickets, comments, …).
  *Why not microservices:* one developer, thesis-sized scope, and a need for simple deployment and database transactions. Module boundaries keep the code maintainable, and a module could be pulled out later if needed.
- **Layered modules.** Inside each module: *Controller* (HTTP) → *Service* (business rules and authorization policies) → *Data access* (ORM) → *PostgreSQL*.
- **Monorepo with a shared contract.** Frontend and backend share TypeScript types, enums and validation schemas from one package, so the API contract can't silently drift.

## 2. System context

```mermaid
flowchart LR
    requester([Requester])
    agent([Agent])
    admin([Admin])

    subgraph stubbi[Stubbi]
        web["Web SPA<br/>React + Vite"]
        api["REST API + WebSocket<br/>NestJS"]
        db[("PostgreSQL")]
        files[("File storage<br/>local disk / S3-compatible")]
    end

    smtp["SMTP server<br/>Mailpit in development"]

    requester --> web
    agent --> web
    admin --> web
    web -->|"JSON over HTTPS, WebSocket"| api
    api -->|"Prisma ORM"| db
    api --> files
    api -->|"notification emails"| smtp
```

## 3. Technology stack *(proposed)*

TypeScript across the whole stack: one language, shared types and validation between client and server, and a large ecosystem. Exact versions get pinned in Step 2, using the current LTS/stable releases.

| Layer | Choice | Why |
|---|---|---|
| Language | **TypeScript** (strict mode) | One language end to end; compile-time safety |
| Frontend framework | **React** + **Vite** | Industry standard, fast dev server, huge ecosystem |
| Routing | **React Router** | De-facto standard SPA routing |
| Server state | **TanStack Query** | Caching, refetching, pagination and optimistic updates without hand-written stores |
| Forms & validation | **React Hook Form** + **Zod** | Performant forms; Zod schemas shared with the backend |
| UI | **Tailwind CSS** + **shadcn/ui** | Accessible components that live in the repo and are easy to customise |
| Charts | **Recharts** | Simple React charts for dashboards |
| Backend framework | **NestJS** (Node.js LTS) | Opinionated modular architecture (modules, controllers, services, guards) that maps directly to the diagrams in this document |
| ORM & migrations | **Prisma** | Type-safe queries, schema-first modelling, versioned migrations |
| Database | **PostgreSQL** | Reliable relational DB, transactions, full-text search, JSON support |
| Auth | **JWT access token + rotating refresh token** (httpOnly cookie), **argon2** hashing | Stateless API calls with revocable sessions; modern password hashing |
| Realtime | **WebSocket** (Socket.IO via `@nestjs/websockets`) | Push notifications and live ticket updates |
| Email | **Nodemailer** → SMTP; **Mailpit** locally | Standard, testable without sending real emails |
| API docs | **OpenAPI / Swagger** (`@nestjs/swagger`) | Generated, always-current API reference |
| Testing | **Vitest** / **Jest**, **Supertest**, **React Testing Library**, **Playwright** | Unit, integration, component and end-to-end layers |
| Monorepo tooling | **pnpm workspaces**, ESLint, Prettier | Fast installs, one lockfile, consistent style |
| Infrastructure | **Docker** + **Docker Compose**, **nginx** | Same environment in development, CI and production |
| CI | **GitHub Actions** | Lint, typecheck, test and build on every pull request |

### Alternatives considered

| Option | Strengths | Why not the default |
|---|---|---|
| Java **Spring Boot** + React | Very common in theses, mature, strong typing | Two languages, no shared contract, more boilerplate |
| **ASP.NET Core** + React | Excellent tooling, performant | Two languages, no shared contract between client and server |
| **Django** / FastAPI + React | Fast to build, Django admin for free | Two languages; weaker end-to-end typing |
| **Next.js** full-stack | One framework for UI and API | Blurs frontend/backend layers, which makes the architecture harder to present in a thesis |

## 4. Repository layout *(target)*

```text
stubbi/
├── apps/
│   ├── api/                  # NestJS backend
│   │   ├── prisma/           # schema.prisma, migrations, seed
│   │   └── src/
│   │       ├── common/       # guards, decorators, pipes, filters, interceptors
│   │       ├── config/       # typed + validated environment config
│   │       ├── modules/      # auth, users, teams, categories, tickets, comments,
│   │       │                 # attachments, notifications, reports
│   │       └── main.ts
│   └── web/                  # React + Vite frontend
│       └── src/
│           ├── app/          # providers, router, layout shell
│           ├── components/   # shared UI (shadcn/ui lives in components/ui)
│           ├── features/     # auth, tickets, admin, dashboard, notifications
│           ├── lib/          # api client, socket client, utils
│           └── main.tsx
├── packages/
│   └── shared/               # enums, Zod schemas, DTO types shared by api + web
├── docs/                     # this documentation (+ adr/)
├── docker-compose.yml
├── CLAUDE.md
└── README.md
```

## 5. Backend

### 5.1 Module map

```mermaid
flowchart TB
    subgraph api["apps/api — NestJS modular monolith"]
        direction TB
        auth["AuthModule<br/>login, refresh, logout, me"]
        users["UsersModule"]
        teams["TeamsModule"]
        categories["CategoriesModule"]
        tickets["TicketsModule<br/>CRUD, assignment, state machine"]
        comments["CommentsModule<br/>replies, internal notes"]
        attachments["AttachmentsModule"]
        notifications["NotificationsModule<br/>in-app, email, WebSocket"]
        reports["ReportsModule"]
        common["Common<br/>guards, pipes, filters, events"]
        prisma["PrismaModule"]
    end

    auth --> users
    tickets --> users
    tickets --> teams
    tickets --> categories
    comments --> tickets
    attachments --> tickets
    reports --> tickets
    tickets -. "domain events" .-> notifications
    comments -. "domain events" .-> notifications
    users & teams & categories & tickets & comments & attachments & notifications & reports --> prisma
```

Solid arrows are direct dependencies. Dotted arrows are **domain events**: e.g. `TicketAssigned` is emitted by the tickets module and handled by notifications, so the tickets module doesn't depend on notifications.

### 5.2 Request lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant C as Web client
    participant G as JwtAuthGuard + RolesGuard
    participant P as ZodValidationPipe
    participant Ctl as TicketsController
    participant S as TicketsService
    participant DB as Prisma / PostgreSQL

    C->>G: PATCH /api/v1/tickets/42 with Bearer token
    G->>G: Verify JWT and check role
    alt Token invalid or role not allowed
        G-->>C: 401 or 403
    end
    G->>P: Validate request body
    P->>Ctl: Typed DTO
    Ctl->>S: update(currentUser, id, dto)
    S->>DB: Load ticket
    S->>S: Resource policy and state machine check
    S->>DB: Update ticket and write TicketEvent in one transaction
    S-->>Ctl: Updated ticket
    Ctl-->>C: 200 OK with JSON
```

### 5.3 Cross-cutting concerns

| Concern | Approach |
|---|---|
| Configuration | Environment variables validated at startup; the app refuses to start on invalid config |
| Validation | Every request body, query and param is validated with shared Zod schemas |
| Errors | Global exception filter returns one JSON error shape: `statusCode`, `error`, `message`, `details`, `requestId` |
| Logging | Structured JSON logs (pino) with a request ID on every line |
| API versioning | URL prefix `/api/v1` |
| Pagination | `page` + `pageSize` query params; responses include `items` and `total` |
| Time | Stored and sent as UTC ISO 8601; the frontend formats to local time |
| IDs | UUID primary keys; tickets also get a sequential human-readable `number` |
| Domain events | In-process event emitter; add a queue (e.g. BullMQ + Redis) only if background load needs it |

## 6. Frontend

```mermaid
flowchart TB
    subgraph web["apps/web"]
        router["Router + route guards<br/>RequireAuth, RequireRole"]
        pages["Feature pages<br/>tickets, admin, dashboard"]
        components["UI components<br/>shadcn/ui + Tailwind"]
        query["TanStack Query<br/>server state cache"]
        authctx["Auth context<br/>current user, access token in memory"]
        apiclient["API client<br/>fetch wrapper, auto refresh on 401"]
        socket["Socket client<br/>invalidates queries on events"]
    end

    router --> pages
    pages --> components
    pages --> query
    pages --> authctx
    query --> apiclient
    authctx --> apiclient
    socket --> query
    apiclient -->|"HTTPS"| backend["REST API"]
    socket -->|"WebSocket"| backend
```

- **Feature-based folders:** everything for a feature (pages, components, hooks, API calls) lives in `features/<name>`.
- **Server state** is owned by TanStack Query. No duplicated copies in global stores.
- **Forms** use React Hook Form with the same Zod schemas the API validates against.
- **Route guards** redirect unauthenticated users to login and show a *Forbidden* page for missing roles. The UI hides actions the user can't perform, but the API still enforces everything.

## 7. Domain model *(draft)*

```mermaid
erDiagram
    USER ||--o{ TICKET : "requests"
    USER |o--o{ TICKET : "is assigned"
    TEAM |o--o{ TICKET : "owns queue of"
    CATEGORY ||--o{ TICKET : "classifies"
    TEAM ||--o{ TEAM_MEMBER : "has"
    USER ||--o{ TEAM_MEMBER : "belongs via"
    TICKET ||--o{ COMMENT : "has"
    USER ||--o{ COMMENT : "writes"
    TICKET ||--o{ ATTACHMENT : "has"
    TICKET ||--o{ TICKET_EVENT : "records"
    USER ||--o{ NOTIFICATION : "receives"
    USER ||--o{ SESSION : "has"

    USER {
        uuid id PK
        string email UK
        string passwordHash
        string fullName
        enum role "REQUESTER, AGENT, ADMIN"
        boolean isActive
        datetime createdAt
    }
    TEAM {
        uuid id PK
        string name UK
        string description
    }
    TEAM_MEMBER {
        uuid teamId FK
        uuid userId FK
    }
    CATEGORY {
        uuid id PK
        string name UK
        boolean isActive
    }
    TICKET {
        uuid id PK
        int number UK "human-friendly, e.g. 1042"
        string title
        text description
        enum status
        enum priority
        uuid requesterId FK
        uuid assigneeId FK "nullable"
        uuid teamId FK "nullable"
        uuid categoryId FK
        datetime resolvedAt
        datetime createdAt
        datetime updatedAt
    }
    COMMENT {
        uuid id PK
        uuid ticketId FK
        uuid authorId FK
        text body
        boolean isInternal
        datetime createdAt
    }
    ATTACHMENT {
        uuid id PK
        uuid ticketId FK
        uuid commentId FK "nullable"
        string fileName
        string mimeType
        int sizeBytes
        string storageKey
    }
    TICKET_EVENT {
        uuid id PK
        uuid ticketId FK
        uuid actorId FK
        enum type "CREATED, STATUS_CHANGED, ASSIGNED, ..."
        json payload "old and new values"
        datetime createdAt
    }
    NOTIFICATION {
        uuid id PK
        uuid userId FK
        enum type
        json payload
        datetime readAt "nullable"
        datetime createdAt
    }
    SESSION {
        uuid id PK
        uuid userId FK
        string refreshTokenHash
        datetime expiresAt
        datetime revokedAt "nullable"
    }
```

## 8. Authentication & authorization

### 8.1 Authentication flow

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant W as Web SPA
    participant A as API /auth
    participant DB as PostgreSQL

    U->>W: Enter email and password
    W->>A: POST /auth/login
    A->>DB: Find user and verify argon2 hash
    A->>DB: Create session with hashed refresh token
    A-->>W: Access token in body (about 15 min) and refresh token as httpOnly cookie (about 7 days)
    Note over W: Access token is kept in memory only, never in localStorage
    W->>A: API calls with Bearer access token
    A-->>W: 401 once the access token expires
    W->>A: POST /auth/refresh (cookie sent automatically)
    A->>DB: Validate session and rotate refresh token
    A-->>W: New access token and new refresh cookie
    U->>W: Log out
    W->>A: POST /auth/logout
    A->>DB: Revoke session
```

Reusing a refresh token that was already rotated revokes the whole session. This detects stolen tokens.

### 8.2 Authorization layers

1. **Authentication:** a global `JwtAuthGuard` protects every route. Public routes opt out with `@Public()`.
2. **Role check:** `@Roles(Role.AGENT, Role.ADMIN)` + `RolesGuard` at controller/route level.
3. **Resource policy:** in the service layer, e.g. *a requester can only read their own tickets; an agent can only reassign tickets of their own teams*. These rules are tested with table-driven tests that mirror the [permissions matrix](vision-and-features.md#7-permissions-matrix-draft).

## 9. Deployment view

```mermaid
flowchart LR
    browser["Browser"]

    subgraph compose["Docker Compose"]
        nginx["web: nginx<br/>serves built SPA, proxies API"]
        api["api: NestJS"]
        db[("db: PostgreSQL")]
        mail["mailpit<br/>development only"]
        pgdata[("volume: pgdata")]
        uploads[("volume: uploads")]
    end

    browser -->|"HTTPS"| nginx
    nginx -->|"/api and /socket.io"| api
    api --> db
    api --> mail
    db --- pgdata
    api --- uploads
```

- **Development:** PostgreSQL and Mailpit run in Docker; `api` and `web` run locally with hot reload.
- **CI:** GitHub Actions runs lint, typecheck, unit/integration tests (against a PostgreSQL service container) and builds on each PR.
- **Production:** multi-stage Docker images; database migrations run on deploy.

## 10. Testing strategy

```mermaid
flowchart TB
    e2e["E2E: Playwright<br/>key scenarios per role"]
    integration["Integration: Supertest against real PostgreSQL<br/>endpoints, auth, permissions"]
    component["Component: React Testing Library<br/>forms, lists, guards"]
    unit["Unit: Vitest / Jest<br/>services, state machine, policies, utils"]
    e2e --- integration --- component --- unit
```

From top to bottom: fewer and slower tests at the top, many fast tests at the bottom. Every PR runs the whole suite in CI.

## 11. Security considerations

| Threat (OWASP-oriented) | Mitigation |
|---|---|
| Broken access control | Server-side checks on every request (§8.2); tests for each permission rule |
| Credential attacks | argon2 hashing, rate limiting and temporary lockout on auth endpoints |
| Token theft | Short-lived access token in memory; httpOnly, Secure, SameSite refresh cookie; rotation with reuse detection |
| CSRF | Refresh/logout endpoints need a SameSite cookie **and** a custom request header |
| Injection | Validation on all input; parameterised queries via Prisma |
| XSS | React escaping by default; comment rich text (if added) is sanitised on the server |
| Malicious uploads | Size and MIME allow-list, random storage keys, served with `Content-Disposition: attachment` |
| Misconfiguration | `helmet` security headers, CORS allow-list, secrets only in environment variables, never committed |
| Repudiation | Immutable `TICKET_EVENT` history and audit log of admin actions |

## 12. Architecture decision records

Planned for Step 1, stored in `docs/adr/NNN-title.md`:

| ADR | Decision |
|---|---|
| 001 | Technology stack |
| 002 | Monorepo with pnpm workspaces and a shared contract package |
| 003 | Modular monolith instead of microservices |
| 004 | Authentication with JWT access + rotating refresh tokens |
| 005 | Prisma + PostgreSQL for persistence |
