# ADR-010: Two-factor login with authenticator-app codes (TOTP)

- **Status:** Accepted
- **Proposed on:** 2026-11-15
- **Decided on:** 2026-11-20

## Context

- Today a password alone opens an account. Support and Admin accounts can read every ticket, internal notes included, and admins manage accounts and export reports, so a guessed, reused or phished password of a staff member exposes a lot.
- The roadmap lists *two-factor authentication (TOTP)* as a Step 9 candidate; the author asked how it would be done and wants this decision first.
- Constraints that shape it:
  - **Login and sessions** follow [ADR-006](006-authentication.md): a password login returns a 10-minute JWT access token and sets a rotating refresh-token cookie. A second factor must fit in front of that, without changing the tokens themselves.
  - **Admins create every account** and set temporary passwords; there is no self-service reset by email ([ADR-007](007-roles-and-authorization.md)). A lost phone must be recoverable the same way.
  - **The demo runs offline** on the author's laptop ([ADR-008](008-docker-deployment.md)): no SMS service, no internet, emails only reach Mailpit.
  - **Few packages** ([ADR-002](002-minimal-dependencies.md)) and code the author, who is new to Node.js, can follow.
  - Logins are already rate-limited per IP address and per email address (`express-rate-limit`).

## Decision

### The method: time-based codes from an authenticator app (TOTP)

A person links their account once with an authenticator app (Microsoft Authenticator, Google Authenticator, Aegis, 1Password, …) by scanning a QR code. The app then shows a 6-digit code that changes every 30 seconds. After the password, Stubbi asks for the current code.

TOTP is an open standard ([RFC 6238](https://www.rfc-editor.org/rfc/rfc6238)): the code is an HMAC-SHA1 of the current 30-second step, made with a secret that only the app and the server know. It works **offline** on both sides.

| Setting | Value |
|---|---|
| Secret | 20 random bytes (`crypto.randomBytes`), shown to the app in Base32 |
| Code | 6 digits, HMAC-SHA1, 30-second steps (what every app expects) |
| Clock drift | The step before and after are accepted too (±30 seconds) |
| Replay | A code is accepted only once: the last step used is stored |

**No package for the codes.** `backend/src/lib/totp.ts` makes and checks them with Node's built-in `crypto`, about 30 lines, tested against the standard's own test values. The comparison is constant-time (`crypto.timingSafeEqual`).

### Who uses it

- **Required for Support and Admin.** A staff account without two-factor login is sent to the setup page right after the password, the same way a temporary password leads to *Change password* today (a token claim and a middleware, like `mustChangePassword` and `requirePasswordChanged`). Until it is set up, the account can do nothing else.
- **Optional for requesters.** They can turn it on (and off) on their profile page.

### What is stored

| Where | What | Why |
|---|---|---|
| `User.totpSecret` | The secret, **encrypted** with AES-256-GCM (built into Node) under `TOTP_ENCRYPTION_KEY`, a 32-byte value in `backend/.env` checked at startup | A copy of the database alone can't make codes |
| `User.totpEnabledAt` | When it was switched on (null = off) | |
| `User.totpLastStep` | The last 30-second step used | No code works twice |
| `RecoveryCode` (new table) | 10 one-time codes per person, only their SHA-256 hash, and when each was used | Getting in without the phone; the codes are long random values, so a plain hash is enough (like refresh tokens) |
| `LoginChallenge` (new table) | The hash of a random challenge, the user, when it expires (5 minutes) and how many codes were tried | Ties the code step to a correct password, and caps guessing |

### Turning it on

```mermaid
stateDiagram-v2
    [*] --> Off
    Off --> Pending: "Turn on" + current password
    Pending --> On: first correct code
    Pending --> Off: cancelled, or a new setup started
    On --> Off: "Turn off" + password + code (requesters only)
    On --> Off: admin resets it (lost phone)
    note right of On
        Staff can't stay Off.
        At the next login they are sent to set it up.
    end note
```

1. *Turn on two-factor login* asks for the current password. The API makes a secret and returns it with its `otpauth://` link; it is not active yet.
2. The page shows the link as a **QR code**, and the secret as text to type in by hand.
3. The person types the code their app shows. Only a correct code switches it on, so a failed scan can't lock anyone out.
4. **10 recovery codes** are shown once, to print or save. New ones can be made later (password and code needed), which voids the old ones.

### Logging in

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant A as API /api/auth
    participant DB as PostgreSQL

    B->>A: POST /login (email, password)
    A->>DB: Check the password (as today)
    alt Two-factor login is off (requester)
        A-->>B: Access token + refresh cookie, as today
    else It is on
        A->>DB: Store the hash of a new login challenge (5 minutes)
        A-->>B: { twoFactorRequired: true } + challenge cookie (httpOnly, Path=/api/auth)
        B->>A: POST /login/code (6-digit code, or a recovery code)
        A->>DB: Challenge valid, fewer than 5 tries? Code right and not used before?
        A-->>B: Access token + refresh cookie, as today
    end
```

- **No tokens before the code.** After the password the browser only gets the challenge cookie, which is good for nothing but the code step, for 5 minutes, and is deleted once used.
- **Guessing is capped:** 5 codes per challenge, after which the password must be entered again; failed codes are also rate-limited per IP address, with a counter of their own, so they don't use up the password step's attempts.
- **Sessions are unchanged.** The refresh tokens of ADR-006 keep working; the code is asked for at each new login, not on every refresh.
- A recovery code works in place of the 6-digit code, once.

### A lost phone

- With a recovery code the person logs in and can set up a new phone.
- Without one, an **admin resets** their two-factor login (*Users* page), like setting a temporary password today. The reset signs them out everywhere (their refresh tokens are revoked), is written to the audit log, and they set it up again at the next login. An admin can't reset their own; another admin can.

### API

| Endpoint | Who | What |
|---|---|---|
| `POST /api/auth/login` | Everyone | As today; when two-factor login is on, answers `{ twoFactorRequired: true }` and sets the challenge cookie instead of signing in |
| `POST /api/auth/login/code` | Anyone with a challenge | `{ code }`: the 6-digit code or a recovery code; signs in |
| `POST /api/auth/two-factor/setup` | Logged in | `{ password }`: a new pending secret and its `otpauth://` link |
| `POST /api/auth/two-factor/enable` | Logged in | `{ code }`: switches it on, answers the recovery codes (once) |
| `POST /api/auth/two-factor/disable` | Requesters | `{ password, code }` |
| `POST /api/auth/two-factor/recovery-codes` | Logged in, two-factor on | `{ password, code }`: 10 new codes, the old ones void |
| `DELETE /api/users/:id/two-factor` | Admin | Reset for a lost phone (not their own) |

Audit-log entries: two-factor turned on, turned off, reset by an admin, a recovery code used, new recovery codes made.

### The QR code

Turning the `otpauth://` link into a QR picture is the one part Node and the browser don't do. The proposal is a **small QR library in the frontend**, checked against ADR-002 before it is added (no dependencies of its own, widely used, maintained; listed with its reason in `docs/architecture.md` §3). The secret is always shown as text too, so setup also works by typing it in. If no library passes the checks, the page shows only the text. *Outcome: `qrcode-generator` 2.0.4 passed the checks and is used; `QrCode.tsx` draws its module grid as one SVG path.*

### Demo and tests

- The **demo accounts** (`admin@`, `support@`) get two-factor login switched on by the seed with a fixed, documented secret, so the demo and the end-to-end tests can make codes. This is seed data for the laptop demo only; real accounts always get random secrets.
- The end-to-end helpers compute codes with the same `lib/totp.ts`.

## Consequences

**Positive**

- A stolen or guessed password alone no longer opens a staff account.
- Works offline and costs nothing: no SMS provider, no internet, no email.
- Little new code and at most one small package (the QR picture).
- Sessions, tokens and permission checks stay exactly as in ADR-006 and ADR-007; only the login gets a second step.
- A good thesis topic: an open standard implemented and tested against its own test values.

**Negative**

- Staff need a phone (or a password manager) with an authenticator app, and one more step at each login.
- A lost phone without recovery codes needs an admin.
- A new secret in `.env` (`TOTP_ENCRYPTION_KEY`): if it is lost or changed, every secret becomes unreadable and everyone has to set two-factor login up again. It belongs in the same backup as the database.
- The server clock must be right to within about 30 seconds (normally kept by the operating system).
- TOTP doesn't stop phishing: a fake login page can ask for the code too and use it at once. Passkeys would, at the cost of much more complexity (see below).
- Two new tables, three new user columns, and changes to the login page, the profile page, the *Users* page, the seed and the end-to-end helpers.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| Codes by **SMS** | Needs a paid SMS provider and the internet (the demo is offline); SIM-swap attacks; phone numbers to store |
| Codes by **email** | Only Mailpit receives emails in the demo; an email account is a weaker second factor, and often protected by the same password |
| **Passkeys / WebAuthn** (security keys, Windows Hello, Face ID) | The strongest option and phishing-resistant, but much more involved: browser APIs, attestation, at least one more package (e.g. `@simplewebauthn/server`), and devices that support it. A good later step on top of this |
| A TOTP **package** (`otplib`, `speakeasy`) | The algorithm is about 30 lines with Node's `crypto`; `speakeasy` is no longer maintained. ADR-002 prefers built-ins |
| **Optional for everyone** | Staff can read every ticket and internal note; leaving it optional for them leaves the biggest risk where it is |
| **Required for everyone** | Requesters only see their own tickets; an extra step and a phone for every employee is a high price for that |
| Secret stored **unencrypted** | A leaked database backup would let anyone make valid codes for every account |
| **"Remember this device for 30 days"** | More state (a device cookie and table) and a weaker factor; the refresh token already keeps a person signed in for 7 days |
| The code field on the **same form** as the password | The form can't know beforehand whether the account uses two-factor login, so requesters without it would see a field they can't fill. The two-step login is the usual pattern and leaves the password check exactly as it is |

## Points for the author to decide

These are proposed above; changing any of them changes this ADR before it is accepted:

1. **Who:** required for Support and Admin, optional for requesters (proposed), or another split.
2. **QR code:** a small frontend QR library after the ADR-002 checks (proposed), or only the setup key as text.
3. **Admin reset:** admins may reset another person's two-factor login, audit-logged, never their own (proposed).
4. **Demo accounts:** the seed switches it on for the demo staff accounts with a fixed, documented secret (proposed), or the demo accounts stay without it. *Since Step 11 the demo company's staff accounts (`demo-seed.ts`) use the same key.*

The author's answers (2026-11-17): all four as proposed above. The author accepted this ADR on 2026-11-20.
