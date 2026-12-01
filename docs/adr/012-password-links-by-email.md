# ADR-012: Passwords are set through emailed one-time links; admins never see a password

- **Status:** Proposed <!-- Proposed | Accepted | Rejected | Superseded by ADR-NNN. Only the author changes it from Proposed. -->
- **Proposed on:** 2026-12-01
- **Decided on:** —

## Context

Today an admin who creates an account or resets a password gets a **temporary password** shown once on screen, tells it to the person, and the person must choose their own at the next login (`mustChangePassword`, [ADR-007](007-roles-and-authorization.md)). The vision says so explicitly: *"No password reset by email. Admins set a temporary password instead"* (docs/vision-and-features.md §9).

The author wants that changed (2026-12-01):

- An admin must **never see** anyone's password, not even a temporary one.
- A reset sends the person an **email with a link** to a page where they choose a new password.
- People who forgot their password can ask for such a link themselves, from the **login page**.
- **Two-factor login is not touched** by any of this: after a reset the person still logs in with their authenticator code or a recovery code ([ADR-010](010-two-factor-login.md)).

The app already sends email (nodemailer, Step 7) and the demo already runs **Mailpit**, a local mail catcher, so links can be sent and read without the internet.

The author decided the open points on 2026-12-01: an admin's reset stops the old password **at once**; new accounts also get an emailed link instead of a temporary password; a self-service link lasts **1 hour**, an admin's or a new account's link **24 hours**.

## Decision

**One mechanism, a one-time "set your password" link, for three cases:**

| Case | Who starts it | What happens at once | Link lasts |
|---|---|---|---|
| New account | Admin, *New user* | The account is created **without a usable password** | 24 hours |
| Reset by an admin | Admin, *Reset password* | The old password **stops working** and every session ends | 24 hours |
| Forgot password | The person, on the login page | **Nothing** until the link is used (the old password keeps working) | 1 hour |

**The link.**

- The server makes a random token (32 bytes from `crypto.randomBytes`, base64url) and stores only its **SHA-256 hash** with the user, the case, the expiry, a "used at" time and who asked for it, in a new table `PasswordToken`. A fast hash is enough because the token is long and random (the same reasoning as for refresh tokens, [ADR-006](006-authentication.md)).
- The email links to `APP_ORIGIN/set-password#token=…`. The token is after the `#`, so the browser never sends it to the server's logs or, as a `Referer`, to another site; the page reads it and posts it.
- A token works **once**. Using a link voids the person's other open links. Asking for a new link voids the earlier ones of the same kind (see *Forgot password* below for why it never voids an admin's). An expired, used, unknown or voided token gets the same answer: *"This link is no longer valid. Ask for a new one."*
- The email never contains a password, only the link, how long it lasts, and who asked (an admin, or "you, on the login page").

**Setting the password** (`POST /api/auth/password-token`, `{ token, newPassword }`):

- The same password rules as today. The account must be active.
- The new password is stored; the token is marked used and the person's other tokens are voided; `mustChangePassword` is cleared; **every session ends** (refresh tokens revoked) and any half-finished two-factor login challenge is dropped. Audit-logged.
- **Two-factor login stays exactly as it was:** the authenticator secret and the recovery codes are never read or changed by this code. Choosing a password does **not** log the person in: they go to the login page and log in with the new password and then their code, so an attacker who can read the person's email still can't get in without the second factor.

**Forgot password** (`POST /api/auth/password-forgotten`, `{ email }`):

- Always answers `204` with nothing in it, whether or not the email belongs to an account, and the page always says *"If an account exists for this email, we sent a link."* So nobody can find out which emails have accounts.
- Only active accounts get an email. Rate-limited per IP address and per email address, like the login.
- If sending fails, the person sees the same message; the failure is logged on the server.
- **Asking changes nothing about the account** (the author's requirement, 2026-12-01): the old password keeps working, no session ends, and two-factor login stays as it is, until someone actually sets a new password through the link. So anyone can type someone else's email here without locking them out: the owner simply ignores the email. The email says so: *"If you didn't ask for this, ignore this email: your password stays the same."*
- **It can't be used to lock someone out in other ways either:**
  - its rate limit has its own counters, separate from the login's, so many requests for one email never block that person's login;
  - a new forgot-password link voids only earlier **forgot-password** links, never a link an admin sent (for a new account or a reset), so a stranger's request can't cancel the link the person is waiting for.

**Admin actions** (`POST /api/users` and `POST /api/users/:id/password-reset`) no longer answer with a temporary password. A reset first sends the email; only if it was sent are the old password and the sessions stopped. If sending fails, the admin sees an error and nothing about the account has changed. The admin can send a new link at any time, e.g. after a new account's link expired.

```mermaid
sequenceDiagram
    actor P as Person
    participant W as Login / set-password page
    participant A as API
    participant M as Mail (Mailpit in the demo)
    P->>W: Forgot your password? (email)
    W->>A: POST /auth/password-forgotten
    A->>A: active account? token, hash stored, 1 h
    A->>M: email with link …/set-password#token=…
    A-->>W: 204 (the same for every email)
    P->>W: opens the link, types a new password
    W->>A: POST /auth/password-token { token, newPassword }
    A->>A: token valid? set password, token used,<br/>sessions ended, 2FA untouched
    A-->>W: 204
    P->>W: logs in: password, then authenticator or recovery code
```

## Consequences

- ✅ Admins never see or handle anyone's password; a password is only ever typed by its owner.
- ✅ Forgotten passwords no longer need an admin.
- ✅ Two-factor login keeps protecting the account through a reset: a stolen mailbox alone is not enough.
- ✅ The demo keeps working offline: the links arrive in Mailpit (its web page shows them).
- ❌ Email becomes necessary for getting into an account: a wrong email address means the person can't set a password until an admin corrects it and sends a new link.
- ✅ A stranger who asks for someone else's link changes nothing: the old password keeps working and the owner can ignore the email.
- ❌ Anyone who can read the person's email can change their password (but not log in without the second factor). Requesters without two-factor login rely on their mailbox's security, as with most web apps.
- ❌ Someone can still fill a person's inbox with reset emails, up to the rate limit; it is annoying but changes nothing about the account.
- ❌ More to build and test: a new table and migration, two public endpoints with rate limits, two pages, email texts, and end-to-end tests that read Mailpit.
- ❌ Changes accepted decisions: the temporary-password part of [ADR-007](007-roles-and-authorization.md) and the "no reset by email" decision in the vision. If this ADR is accepted, ADR-007 gets a note pointing here, and the vision, API conventions, architecture and user guide are updated. The forced password change (`mustChangePassword`) stays for accounts that already have it (e.g. the seeded demo requester), but no new account gets it.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| Keep temporary passwords shown to the admin (today) | The author wants admins never to see a password, and forgotten passwords to work without an admin |
| Email the temporary password instead of showing it | A password in an email stays readable in the mailbox for good; a one-time link expires and works only once |
| Put the token in the query string (`?token=`) | It would end up in server and proxy logs and could leak in the `Referer` header; after `#` it never leaves the browser on its own |
| Store the token unhashed | Anyone who can read the database could use open links; a hash is useless to them, as for refresh tokens |
| Log the person in right after they set the password | That would skip two-factor login; the author asked that it keep applying |
| Ask for the authenticator code on the set-password page too | It adds a step without adding safety: the login right after asks for it anyway, and requesters without two-factor login have no code |
| Stop the old password as soon as someone asks for a forgot-password link | Anyone who knows an email address could lock its owner out; the author asked that the old password keep working until the new one is actually set |
| Keep the old password working after an admin's reset | An admin usually resets because a password leaked or the person is locked out; stopping it at once is safer (the author's choice) |
| One link lifetime for all cases | Self-service links are used at once (1 hour is enough); links from an admin or for a new account may be read hours later (24 hours) |
