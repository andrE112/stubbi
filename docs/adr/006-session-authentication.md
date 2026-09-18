# ADR-006: Session-based authentication with httpOnly cookies

- **Status:** Accepted. Replaces the JWT access/refresh-token idea from Step 0.
- **Proposed on:** 2026-09-15
- **Decided on:** 2026-09-18

## Context

- Frontend and backend are served from **one origin**: Vite proxies `/api` in development, nginx does it in the demo ([ADR-008](008-docker-deployment.md)).
- Accounts are created by admins. Deactivating a user or changing a password must **take effect immediately**.
- The author is new to Node.js and React; auth must be understandable and hard to get wrong.
- Tokens that JavaScript can read (e.g. in `localStorage`) can be stolen through XSS.

## Decision

**Server-side sessions stored in PostgreSQL, identified by an httpOnly cookie.**

| Step | What happens |
|---|---|
| Password storage | Hash with **Argon2id** using Node.js's built-in `crypto.argon2` (stable since v24.19), OWASP parameters (memory 19 MiB, 2 iterations, parallelism 1), random 16-byte salt. Stored as one string that also records the parameters |
| Login | Look up an active user by email, verify the password, create a random 32-byte token with `crypto.randomBytes`, store the **SHA-256 hash** of the token in `Session` with `expiresAt` = now + 7 days |
| Cookie | `Set-Cookie: stubbi_session=<token>; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800`, plus `Secure` when served over HTTPS |
| Each request | `requireAuth` middleware reads the cookie, hashes it, loads the session and user; rejects expired sessions and deactivated users with `401`; sets `req.user` |
| Logout | Delete the session row and clear the cookie |
| Password change / deactivation | Delete all of that user's sessions (except the current one on password change) |
| Forced password change | If `mustChangePassword` is set, only `me`, `password` and `logout` are allowed (`403 PASSWORD_CHANGE_REQUIRED`) |
| Cleanup | Expired sessions are deleted when found and by an hourly timer |

**CSRF protection** (a malicious site making the browser send requests with our cookie):

1. `SameSite=Lax`: browsers don't attach the cookie to cross-site `POST`, `PATCH` or `DELETE` requests.
2. **Origin check** middleware: state-changing requests must carry an `Origin` header matching the app's own origin.
3. State-changing endpoints accept only JSON or multipart bodies, and CORS is not enabled.

**Brute-force protection:** failed logins are rate-limited per IP address and per email (`express-rate-limit`), and every login response takes about the same time whether or not the email exists.

**Packages:** `cookie-parser` (official Express middleware) and `express-rate-limit`. Hashing and tokens use `node:crypto`.

## Consequences

- ✅ The token is never accessible to JavaScript, so XSS can't steal it.
- ✅ Logout, deactivation and password changes end sessions instantly.
- ✅ The frontend needs no token handling or refresh logic: the browser sends the cookie automatically, including for the Server-Sent Events stream.
- ✅ Only two small packages; cryptography comes from Node.js itself.
- ❌ One indexed database lookup per request. Negligible at the expected load.
- ❌ Works only when frontend and API share a site. That's true in both development and the demo.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| JWT access token + rotating refresh token (Step 0 proposal) | More moving parts (refresh endpoint, rotation, reuse detection, frontend retry logic), and revocation is not immediate. Its main benefit, stateless scaling across servers, doesn't matter here |
| `express-session` + `connect-pg-simple` | Hides how sessions work, and the PostgreSQL store is a smaller, less actively maintained package |
| Token in `localStorage` | Readable by any script on the page, so exposed to XSS |
| Passport.js | An abstraction for many login strategies; Stubbi has exactly one (email + password) |
| `argon2` / `bcrypt` npm packages | Native add-ons that complicate Windows and Docker builds; Node.js 24 has Argon2 built in |
