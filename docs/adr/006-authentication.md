# ADR-006: Authentication with JWT access tokens and rotating refresh tokens

- **Status:** Accepted
- **Proposed on:** 2026-09-18
- **Decided on:** 2026-10-12

**History**

| Date | Event |
|---|---|
| 2026-09-15 | First proposed: server-side sessions stored in PostgreSQL, identified by an httpOnly cookie |
| 2026-09-18 | That version was accepted |
| 2026-09-18 | The author reopened this ADR to replace sessions with **JWT access tokens + rotating refresh tokens**. The session design is kept below under *Alternatives considered* and in git history |
| 2026-10-12 | The author accepted this version |

## Context

- The author proposed replacing server-side sessions with **JWT access tokens and rotating refresh tokens**, a widely used pattern for single-page apps and a good topic for the thesis.
- Frontend and backend share **one origin** in development (Vite proxy) and in the demo (nginx) ([ADR-008](008-docker-deployment.md)).
- Admins create the accounts; users must change a temporary password on first login ([ADR-007](007-roles-and-authorization.md)).
- The author is new to Node.js and React. The design must be understandable, use few packages ([ADR-002](002-minimal-dependencies.md)) and avoid common JWT mistakes.
- No authentication code exists yet (it's built in Step 3), so changing the decision now only affects documentation.

## Decision

Two tokens with different jobs:

| | Access token | Refresh token |
|---|---|---|
| **Purpose** | Proves who the user is on every API request | Gets a new access token when the old one expires |
| **Format** | JWT, signed with HS256 | Random 32 bytes (`crypto.randomBytes`), not a JWT |
| **Lifetime** | **10 minutes** | **7 days** from login (rotation doesn't extend it) |
| **Where the browser keeps it** | In **memory only** (a variable in `frontend/src/api/client.ts`), never in `localStorage` | In an **httpOnly cookie** `stubbi_refresh`: `HttpOnly; SameSite=Strict; Path=/api/auth`, plus `Secure` over HTTPS |
| **How it's sent** | `Authorization: Bearer <token>` header | Automatically by the browser, only to `/api/auth/*` |
| **What the server stores** | Nothing: it's checked with the signature alone | Only the SHA-256 **hash**, in the `RefreshToken` table |

### Access token (JWT)

- Created and checked with **`jose`**: `new SignJWT(...)` to sign, `jwtVerify(...)` to verify. `jose` has no dependencies of its own and is actively maintained.
- Claims: `sub` (user ID), `role`, `mustChangePassword`, `iss: "stubbi"`, `aud: "stubbi-web"`, `iat`, `exp`. Since [ADR-010](010-two-factor-login.md) also `mustSetUpTwoFactor`.
- Signed with **HS256** using `JWT_SECRET`, a random value of at least 32 bytes kept in `backend/.env` and validated at startup. Only the backend creates and checks tokens, so one shared secret is enough.
- `requireAuth` verifies the signature, expiry, issuer, audience and algorithm (`algorithms: ['HS256']`, so a token claiming another algorithm is rejected), then sets `req.auth` from the claims **without a database lookup**.

### Refresh token and rotation

```mermaid
sequenceDiagram
    autonumber
    participant W as Frontend
    participant A as Backend /api/auth
    participant DB as PostgreSQL
    participant X as Attacker

    W->>A: POST /login with email and password
    A->>DB: Verify password, store hash of refresh token R1 (new family)
    A-->>W: accessToken in JSON, cookie stubbi_refresh = R1
    Note over W: Access token kept in memory, sent as Bearer
    W->>A: GET /api/tickets with Bearer token
    A-->>W: 401 once the access token has expired
    W->>A: POST /refresh (cookie R1)
    A->>DB: Mark R1 as used, store R2 in the same family
    A-->>W: New accessToken, cookie stubbi_refresh = R2
    W->>A: Retry GET /api/tickets
    Note over X: Later, a stolen copy of R1 is used
    X->>A: POST /refresh (cookie R1)
    A->>DB: R1 was already used, so revoke the whole family
    A-->>X: 401
    Note over W: R2 is revoked too, so the real user must log in again
```

- **Table `RefreshToken`:** `id`, `userId`, `familyId` (one per login), `tokenHash` (unique), `expiresAt`, `usedAt`, `revokedAt`, `createdAt`. It replaces the planned `Session` table.
- **Rotation:** every successful `POST /api/auth/refresh` marks the presented token as used and issues a new one in the same family, in one database transaction.
- **Reuse detection:** if a token that was already used is presented again, someone may have stolen it, so every token in that family is revoked and the user must log in again.
- **Race tolerance:** if a used token comes back within **10 seconds** of its first use, it's treated as a race, not theft (e.g. two tabs refreshing at once), and gets a new token instead of revoking the family.
- **Logout** revokes the family and clears the cookie.
- **Password change, deactivation and role change** revoke all of the user's families. A password change revokes the caller's own login too and hands the caller a brand-new refresh token, so nothing issued before the change survives it.
- **Cleanup:** expired rows are deleted by an hourly timer (a revoked row stays until it has expired too).

### Endpoints

| Endpoint | Auth | Result |
|---|---|---|
| `POST /api/auth/login` | email + password | `{ accessToken, user }`, sets the refresh cookie |
| `POST /api/auth/refresh` | refresh cookie | `{ accessToken, user }`, sets a new refresh cookie |
| `POST /api/auth/logout` | refresh cookie | `204`, clears the cookie |
| `GET /api/auth/me` | Bearer | the current user |
| `POST /api/auth/password` | Bearer | changes the password, returns a new access token |

### Frontend behaviour

- **On page load**, the access token is gone (it only lived in memory), so the root loader calls `POST /api/auth/refresh`. If the cookie is valid, the user stays logged in without seeing a login form. If not, they're sent to `/login`.
- **On a `401`**, the API client calls `/refresh` **once** and retries the original request once. Concurrent requests share the same refresh call, a *single-flight* promise, so a burst of `401`s causes one refresh, not several. If the refresh fails, the user goes to the login page.
- **Forced password change:** when the token says `mustChangePassword`, the router only allows the change-password page.

### Protections kept from the session design

- Passwords hashed with **Argon2id** from `node:crypto`, with OWASP parameters.
- **Login rate limiting** per IP and per email (`express-rate-limit`), and the same response time for unknown emails.
- **CSRF:** API calls carry the token in a header, which browsers never add on their own, so they aren't exposed to CSRF. The refresh cookie is `SameSite=Strict`, limited to `/api/auth`, and those endpoints also check the `Origin` header.

**Packages:** `jose` (new) plus the already planned `cookie-parser` and `express-rate-limit`.

## Consequences

- ✅ An industry-standard, well-documented pattern and a strong thesis topic: signed tokens, claims, expiry, rotation, reuse detection.
- ✅ Most requests are checked without a database lookup (stateless verification).
- ✅ The refresh token is never readable by JavaScript, and a stolen refresh token is detected on its next use.
- ✅ API requests are not exposed to CSRF, because the token travels in a header.
- ❌ **Revocation is not instant.** After deactivation, a role change or a password change, an access token that was already issued keeps working **for up to 10 minutes**. ADR-007 says deactivation "ends all their sessions": with this design the refresh tokens end immediately, and access follows within 10 minutes. Closing that gap would need a database check on every request, which removes the stateless benefit.
- ❌ **The access token lives in JavaScript memory.** A successful XSS attack could read it and use it until it expires (up to 10 minutes). With the session design XSS could still act as the user, but couldn't take the credential away.
- ❌ **More code and more edge cases:** a refresh endpoint, rotation and reuse detection, the refresh-and-retry logic with single-flight in the frontend, a silent refresh on page load, the race window for multiple tabs, and managing `JWT_SECRET`.
- ❌ **Live updates (Step 7) get harder.** The browser's `EventSource` can't send an `Authorization` header, and putting the token in the URL would leak it into logs. The preferred solution is a short-lived, single-use *stream ticket*: `POST /api/notifications/stream-ticket` with the Bearer token returns a random ticket valid for 30 seconds, and the stream URL carries that ticket. The final choice is made in Step 7. **Decided in [ADR-009](009-live-updates.md) (2026-11-12):** no stream ticket; the browser reads the stream with `fetch`, which sends the `Authorization` header like every other request.
- ❌ `JWT_SECRET` must be kept secret and differ per environment. Changing it logs everyone out.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| **Server-side sessions in PostgreSQL with an httpOnly cookie** (the accepted version of this ADR from 2026-09-18) | Simpler, with instant revocation and no token handling in JavaScript. Replaced at the author's request in favour of the JWT pattern. **If this proposal is rejected, ADR-006 returns to this design** |
| JWT with a database check on every request | Instant revocation, but loses the stateless benefit, which is the main reason to use JWT |
| Refresh token as a JWT | Can't be revoked without a database entry anyway; a random value plus a hash is simpler and just as safe |
| Access token in `localStorage` | Survives reloads, but any XSS can steal it at any time |
| RS256/EdDSA key pairs instead of HS256 | Needed only when other services verify tokens; Stubbi has one backend |
| `jsonwebtoken` | Most common in tutorials, but has 10 dependencies and releases less often than `jose` |
| `passport-jwt` | No release since 2022, and Passport adds a layer we don't need |
| `better-auth` or another full auth framework | Replaces much of ADR-006/ADR-007 with a large, opinionated dependency that hides how authentication works |
