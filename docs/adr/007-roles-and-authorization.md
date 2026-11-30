# ADR-007: Three roles, admin-created accounts, authorization in the API

- **Status:** Accepted
- **Proposed on:** 2026-09-15
- **Decided on:** 2026-09-18

## Context

- Stubbi serves **one organisation**. The author decided that admins create all accounts (no self-registration, no SSO) and that there are three roles: Requester, Support and Admin.
- Tickets contain internal information (internal notes, other employees' requests), so access must be enforced reliably.
- Frontend checks can always be bypassed with tools like `curl`.

## Decision

**Roles.** Each user has exactly one role stored on their account: `REQUESTER`, `SUPPORT` or `ADMIN`. Admin includes every Support capability.

**Accounts.** Only admins create accounts, with a temporary password and `mustChangePassword = true`. Until the user sets a new password, the API allows only *change password*, *me* and *logout*. Accounts are deactivated, never deleted, which also ends all their sessions.

**Authorization happens in the API, in two layers:**

```mermaid
flowchart LR
    req["Request"] --> authn["requireAuth<br/>valid access token?"]
    authn -->|no| e401["401 Unauthorized"]
    authn -->|yes| role["requireRole<br/>role allowed for endpoint?"]
    role -->|no| e403["403 Forbidden"]
    role -->|yes| service["Service rule<br/>may this user act on this record?"]
    service -->|"cannot see record"| e404["404 Not Found"]
    service -->|"can see but not change"| e403b["403 Forbidden"]
    service -->|yes| ok["Perform action"]
```

1. **Route middleware** `requireAuth` and `requireRole(...roles)` protect each endpoint by role.
2. **Service rules** check the specific record: a requester can only see their own tickets, only Support/Admin may write internal notes, status changes must follow the lifecycle. These rules live in one place per module (e.g. `tickets.policy.ts`) and are covered by table-driven tests that mirror the [permissions matrix](../vision-and-features.md#8-permissions-matrix).

**Hiding existence.** If a user may not see a record, the API answers `404 Not Found`, so users can't probe which ticket numbers exist.

**Frontend.** The UI hides links and buttons the user can't use, purely for convenience. The API remains the source of truth.

## Consequences

- ✅ Simple model that's easy to explain and test: one role per user, rules in known places.
- ✅ Bypassing the UI gains nothing, because every rule is enforced on the server.
- ❌ Admins do all onboarding and password resets manually. Acceptable for one organisation.
- ❌ Finer permissions (e.g. per-category support staff) would need a new ADR.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| Self-registration | Rejected by the author; the organisation controls who has access |
| Permission-based RBAC (roles → many permissions tables) | Flexible but more tables and UI; three fixed roles are enough |
| A fourth Manager role | Considered in Step 0; the author chose three roles |
| Returning 403 for invisible records | Reveals that a ticket exists; 404 is safer |
