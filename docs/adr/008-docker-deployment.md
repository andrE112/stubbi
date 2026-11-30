# ADR-008: Docker Compose for development and the laptop demo

- **Status:** Accepted
- **Proposed on:** 2026-09-15
- **Decided on:** 2026-09-18

## Context

- The author wants to use Docker.
- The thesis defence will run **on the author's laptop** (Windows 11), possibly without reliable internet.
- During development, code changes should show up instantly (hot reload), which is slower and more fiddly inside containers on Windows.

## Decision

Two Compose files:

| File | Used for | Services |
|---|---|---|
| `compose.yaml` | Everyday development | `db` (PostgreSQL 18), `mailpit` (catches emails, from Step 7) |
| `compose.prod.yaml` | Production-like run, the laptop demo | `frontend` (nginx serving the built React app, proxying `/api`), `backend` (Node.js API), `db`, `mailpit` |

```mermaid
flowchart LR
    subgraph dev["Development"]
        direction TB
        vite["Vite dev server<br/>runs on host, hot reload"]
        api1["Backend<br/>runs on host, watch mode"]
        db1[("db container<br/>PostgreSQL")]
        vite -->|"proxy /api"| api1 --> db1
    end
    subgraph demo["Laptop demo: compose.prod.yaml"]
        direction TB
        nginx["frontend container<br/>nginx + built app"]
        api2["backend container<br/>Node.js"]
        db2[("db container<br/>PostgreSQL")]
        nginx -->|"proxy /api"| api2 --> db2
    end
```

- **Development:** PostgreSQL runs in Docker; frontend and backend run directly with Node.js for fast reloads. The Vite dev server proxies `/api` to the backend, so the browser sees one origin, like in the demo.
- **Demo / production-like:** `docker compose -f compose.prod.yaml up` builds and starts everything. The backend applies database migrations on startup. Data lives in named volumes (`pgdata`, `uploads`).
- **Offline-ready:** images are built and pulled in advance; the app loads no external fonts, scripts or images. `docker/offline-check.yaml` proves it by starting the database, backend and Mailpit on a network without a way out.
- **This computer only:** the demo uses the example secrets written in `compose.prod.yaml`, so its ports are published on `127.0.0.1` (app on 8080, Mailpit on 8026), not to the network.
- **Backup and restore:** `npm run demo:backup` and `npm run demo:restore` (`scripts/`, plain Node.js around `docker compose`) save and bring back the database and the uploaded files (Step 11; [operations guide](../operations-guide.md)).
- **Multi-stage Dockerfiles** for `frontend` and `backend` keep images small (build tools are not shipped).
- A seed script creates demo users and realistic tickets for the defence (Step 11: `db:seed:demo`, which the backend container runs on every start with `--if-empty`, so only an empty database gets it).

## Consequences

- ✅ The demo runs with a single command, the same way on any machine with Docker.
- ✅ Fast development loop without container file-sync issues on Windows.
- ✅ Same-origin setup (proxy) in both modes, so the refresh cookie and the `Origin` check behave identically.
- ❌ Node.js must also be installed on the laptop for development.
- ❌ No public URL; examiners see the app on the author's screen. A cloud deployment would need a new ADR.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| Cloud server (VPS) | The author chose the laptop; avoids cost and dependency on internet |
| Everything in containers during development | Slower hot reload and file watching on Windows; harder to debug for a beginner |
| No Docker, install PostgreSQL locally | Author wants Docker; containers make the demo reproducible |
