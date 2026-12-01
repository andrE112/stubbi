# Stubbi — Operations Guide

How to install, start, stop, reset, back up and restore Stubbi's **laptop demo**: the production-like setup in `compose.prod.yaml` ([ADR-008](adr/008-docker-deployment.md)). Using the app is explained in the [User guide](user-guide.md); setting up a development environment is in the [README](../README.md#development).

- [1. What runs](#1-what-runs)
- [2. Install](#2-install)
- [3. Start, stop, update](#3-start-stop-update)
- [4. Demo data](#4-demo-data)
- [5. Backup and restore](#5-backup-and-restore)
- [6. Working without internet](#6-working-without-internet)
- [7. Secrets and the network](#7-secrets-and-the-network)
- [8. Troubleshooting](#8-troubleshooting)
- [9. Checklist before a demo](#9-checklist-before-a-demo)

## 1. What runs

Four containers, started in order through health checks:

```mermaid
flowchart LR
    browser["Browser<br/>http://localhost:8080"]
    subgraph stack["docker compose -f compose.prod.yaml (project stubbi-prod)"]
        frontend["frontend<br/>nginx: the built app, proxies /api"]
        backend["backend<br/>Node.js API"]
        db[("db<br/>PostgreSQL 18")]
        mailpit["mailpit<br/>catches the emails"]
    end
    browser --> frontend --> backend --> db
    backend --> mailpit
    db --- pgdata[("volume pgdata")]
    backend --- uploads[("volume uploads")]
```

| Address | What |
|---|---|
| http://localhost:8080 | Stubbi |
| http://localhost:8026 | Mailpit: every email Stubbi sends, instead of delivering it. New accounts' and reset passwords' **links to choose a password** arrive here too (ADR-012): open the email and click the link |

Both are reachable from this computer only (`127.0.0.1`). The data lives in two Docker volumes: `pgdata` (the database) and `uploads` (attached files). They survive stopping, restarting and rebuilding the containers.

The demo is separate from development: its own project name (`stubbi-prod`), database, volumes and ports. Both can run at the same time.

## 2. Install

Needed:

- **Docker Desktop** (Windows, macOS) or Docker Engine with the Compose plugin (Linux), running.
- **Git**, to get the code.
- **Node.js 24** only for the backup and restore scripts (section 5). Starting the demo doesn't need it.
- A few GB of free disk space for the images.

```bash
git clone https://github.com/andrE112/stubbi.git
cd stubbi
docker compose -f compose.prod.yaml build
```

`build` downloads the base images and npm packages and builds Stubbi. That is the **only step that needs internet**; it takes a few minutes the first time.

## 3. Start, stop, update

All commands run in the `stubbi` folder.

| Task | Command |
|---|---|
| Start (and build, if something changed) | `docker compose -f compose.prod.yaml up --build -d` |
| Start without building (offline) | `docker compose -f compose.prod.yaml up -d` |
| See what runs and whether it's healthy | `docker compose -f compose.prod.yaml ps` |
| Follow the backend's log | `docker compose -f compose.prod.yaml logs -f backend` |
| Stop (keeps all data) | `docker compose -f compose.prod.yaml down` |
| Stop and **delete all data** | `docker compose -f compose.prod.yaml down -v` |

**What a start does.** `up -d` returns when the containers are started; Stubbi is ready when `ps` shows `backend` as *healthy* (usually 10–30 seconds). On every start the backend:

1. applies database migrations that haven't run yet (`prisma migrate deploy`);
2. loads the demo company **if the database is empty** (the first start, or after `down -v`); otherwise it keeps the data;
3. starts the API.

**Update to a newer version:** `git pull`, then the start command with `--build`. The migrations bring the existing database up to date; the data stays.

**Log in:** see [section 4](#4-demo-data).

## 4. Demo data

The first start loads *Brightwater Logistics*, a made-up company: 25 people, three teams, 120 tickets from the last 90 days in every status, notifications and 15 help articles. Every run produces the same tickets.

Every account has the password `Stubbi!Demo1`. Support and Admin accounts also ask for a two-factor code: add the key `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP` to an authenticator app (*enter a setup key*, time-based, 6 digits). One entry in the app works for all of them.

| Email | Role |
|---|---|
| `employee@stubbi.local` | Requester (no second step; has a question to answer and a solution to confirm and rate) |
| `support@stubbi.local` | Support |
| `admin@stubbi.local` | Admin |
| `clara.weiss@brightwater.example` | Admin |
| `lena.hofer@brightwater.example` and four more | Support |
| `anna.keller@brightwater.example` and 14 more | Requester |

The full list is in the [README](../README.md#demo-data-a-small-company).

**Refresh the data.** The tickets' dates are counted back from the moment they were loaded, so after a few days "2 hours ago" has become "3 days ago" and more tickets are overdue. Load it again shortly before a demo:

```bash
docker compose -f compose.prod.yaml exec backend npm run db:seed:demo -- --reset
```

`--reset` **replaces everything** in the demo database: accounts, tickets, comments, files, notifications, groups, categories, articles, the audit log and the SLA targets (back to the demo's: the defaults, plus own times for *Security*, *Account & access* and *Hardware*). It can't be undone; make a backup first if anything matters.

## 5. Backup and restore

While the demo runs (Node.js 24 needed, no `npm install`):

```bash
npm run demo:backup
```

This writes a new folder `backups/stubbi-<date>-<time>/` (UTC) with two files:

- `database.dump`: the whole database (`pg_dump`, compact format);
- `uploads.tar`: every attached file.

A backup never overwrites another one, and a failed backup leaves no folder behind. `backups/` is ignored by git: **a backup holds real data** (names, emails, password hashes, the conversations), so keep it as private as the demo itself.

Restore one:

```bash
npm run demo:restore -- backups/stubbi-2026-11-23-091542
```

It asks first, because it **replaces all data of the demo**; `--yes` skips the question. Then it stops the backend, empties the database and loads the dump in one transaction, replaces the uploaded files, and starts the backend again, which applies migrations newer than the backup. So an older backup works with a newer version.

- If the demo isn't running, the restore says so and changes nothing.
- If a step fails, the backend stays stopped (otherwise it would load the demo data into the empty database and hide the problem). Fix the cause and run the restore again; the backup itself is unchanged.
- **Two-factor secrets** are stored encrypted with `TOTP_ENCRYPTION_KEY`. Restore on a setup with the same key (the default one, or your own; section 7), or everyone must set up two-factor login again (an admin resets it).

## 6. Working without internet

After the images are built (section 2), the demo needs no internet: the page loads nothing from other sites, the backend asks nothing from outside Docker, and emails stay in Mailpit. Start it **without** `--build`, which may look up base images online:

```bash
docker compose -f compose.prod.yaml up -d
```

To prove it before a demo, start it on a Docker network with no way out:

```bash
docker compose -f compose.prod.yaml -f docker/offline-check.yaml up -d
```

Only nginx is on the normal network, so `localhost:8080` still opens; the database, backend and Mailpit can't reach the internet. The app must work the same. Stop it with `down` (the same `-f` options) and start normally afterwards.

## 7. Secrets and the network

The demo runs with **example secrets** written in `compose.prod.yaml` (database password, `JWT_SECRET`, `TOTP_ENCRYPTION_KEY`) and published demo accounts. That's safe only because it is reachable from this computer alone. Before opening it to a network:

1. Set your own secrets in the environment or a `.env` file next to `compose.prod.yaml` (Compose reads it):

   | Variable | Value |
   |---|---|
   | `POSTGRES_PASSWORD` | a long random password (only before the database is first created) |
   | `JWT_SECRET` | at least 32 random characters: `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"` |
   | `TOTP_ENCRYPTION_KEY` | 64 hexadecimal characters: `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` |
   | `APP_ORIGIN` | the address people open, e.g. `https://stubbi.example.org` |

2. Replace the demo data with real accounts (the demo accounts' password and two-factor key are public).
3. In `compose.prod.yaml`: put HTTPS in front of it and add `COOKIE_SECURE: 'true'` to the backend's `environment`; change the port binding `127.0.0.1:8080:80`.
4. Connect a real mail server: `SMTP_HOST`, `SMTP_PORT` and `MAIL_FROM` in the backend's `environment` (a login and encryption would need to be added to `backend/src/lib/mailer.ts`).

Keep `TOTP_ENCRYPTION_KEY` with the backups: without it, the stored two-factor secrets can't be read.

None of this is needed for the laptop demo. More in [architecture.md §12](architecture.md#12-security-considerations).

## 8. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `error during connect` / `Cannot connect to the Docker daemon` | Docker Desktop isn't running. Start it and wait until it says *running*. |
| `port is already allocated` for 8080 or 8026 | Another program uses the port. Stop it, or change the left number in `ports:` in `compose.prod.yaml` (e.g. `127.0.0.1:8081:80`) and open that port. |
| The page says *502 Bad Gateway* | The backend isn't ready yet, or it failed. `ps` shows its state; `logs backend` shows why. |
| The backend keeps restarting | Read `logs backend`. A failed migration or an invalid setting is named there. |
| Login works, but the code is always wrong | The computer's clock is off. Codes change every 30 seconds; the laptop and the phone must have the right time (Windows: *Settings → Time → Sync now*). |
| A new version shows the old page | Start with `--build`, then reload the page with Ctrl+F5. |
| The demo data looks old | Refresh it (section 4). |
| Everything is broken and the data doesn't matter | `down -v`, then `up --build -d`: a fresh start with new demo data. |

## 9. Checklist before a demo

1. The day before, with internet: `git pull`, `docker compose -f compose.prod.yaml build`.
2. Optional: the offline check (section 6).
3. `docker compose -f compose.prod.yaml up -d`; wait for `backend` to be *healthy*.
4. Refresh the demo data (section 4), so the dates are fresh.
5. `npm run demo:backup`, so you can return to this state after trying things out.
6. Open http://localhost:8080 and http://localhost:8026; log in once per role; check the phone's authenticator app gives codes that work.
