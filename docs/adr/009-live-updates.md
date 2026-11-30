# ADR-009: Live updates over Server-Sent Events, read with `fetch` and the access token

- **Status:** Accepted
- **Proposed on:** 2026-11-12
- **Decided on:** 2026-11-12 (the author chose the `fetch` stream over the stream ticket)

## Context

- Step 7 wants people to see changes without reloading: a new reply appears on an open ticket, and the bell's number goes up.
- [ADR-002](002-minimal-dependencies.md) already chose **Server-Sent Events (SSE)** for this: one long-lived HTTP response on which the server writes small text events. Stubbi only pushes from the server to the browser, so nothing more is needed.
- [ADR-006](006-authentication.md) left one question open for this step. The API knows who is calling from the JWT access token in the `Authorization` header. The browser's built-in `EventSource` **can't send that header**. The refresh cookie doesn't help either: it is only sent to `/api/auth`.
- ADR-006 named a *stream ticket* as the preferred way around that, with the final choice to be made here.

## Decision

**The browser reads the stream with `fetch`, not with `EventSource`,** and sends the access token like every other request.

```mermaid
sequenceDiagram
    participant W as Browser
    participant A as Backend

    W->>A: GET /api/notifications/stream<br/>Authorization: Bearer access token
    A->>A: requireAuth, as for every endpoint
    A-->>W: 200, Content-Type: text/event-stream (stays open)
    A-->>W: event ticket.changed with the ticket's ID
    W->>A: The page's loaders fetch the data again
    A-->>W: comment lines every 25 s (keeps the connection alive)
    Note over A: the access token expires
    A-->>W: The server ends the response
    W->>A: Connects again, after the API client refreshed the token
```

- **Server.** `GET /api/notifications/stream` runs through `requireAuth` and `requirePasswordChanged`, then keeps the response open and writes events in the standard SSE text format. A small in-memory list holds the open responses per user. The notifications module listens to the event bus (`lib/events.ts`) and writes to the responses of the people concerned.
- **What is sent.** Only *that* something changed, never the data: `ticket.changed` with the ticket's ID (`data: {"ticketId":42}`), and `notification` when the person got a new notification. The page then loads the data again through the normal endpoints, which check the permissions as always. `ticket.changed` goes to the people who may see the ticket: Support and Admin, and the ticket's requester.
- **Browser.** One small module opens the stream with the existing API client (`apiRequest`, which adds the token and refreshes it on a 401), reads the response body piece by piece, and calls React Router's `revalidate()` for the events that concern the page shown: a notification always (the bell), a changed ticket only on the ticket list and on that ticket's page. Events that arrive together cause one reload, and a reload waits while a form is being sent. When the connection ends for any reason, it connects again, waiting longer each time (from 1 second, doubling up to 30 seconds) while the server can't be reached.
- **The stream ends with the token.** The server closes each stream when the access token it was opened with expires (10 minutes at most). The browser reconnects with a fresh token. So a deactivated account, or a role change, takes effect on the stream within the same 10 minutes as on the rest of the API (ADR-006).
- **One process.** The list of open streams lives in the backend's memory. That fits the modular monolith ([ADR-004](004-modular-monolith.md)): there is exactly one backend process.

## Consequences

- ✅ **No credential in a URL.** The token travels in a header, as everywhere else; nothing secret ends up in server or proxy logs.
- ✅ **One way to prove who you are.** The stream uses the same middleware as every endpoint. There is no second mechanism to build, test and keep safe.
- ✅ **No new dependency and no new endpoint** besides the stream itself. `fetch` and streamed response bodies are built into every current browser.
- ✅ Events carry IDs only, so a mistake in "who gets which event" can at worst cause a needless reload, never show data to the wrong person.
- ❌ **About 40 lines of our own code** to split the stream into events and to reconnect, which `EventSource` would do by itself.
- ❌ The stream reconnects every 10 minutes at the latest. An event during the short gap would be missed, so the browser also reloads the page's data right after each reconnect.
- ❌ The documentation's earlier wording ("`EventSource`") changed with this decision: [ADR-002](002-minimal-dependencies.md)'s table of built-ins and `architecture.md` now name the `fetch` stream.
- ❌ A proxy in between must not collect the response before passing it on. The demo's nginx already forwards `/api` unbuffered (`proxy_buffering off`), and the stream also says so itself (`X-Accel-Buffering: no`).
- ❌ **A stream holds one of the browser's few connections** to the site (about six over HTTP/1.1) for as long as it is open. So only the visible tab listens: a tab hangs up when it is hidden and, when shown again, connects and loads its data once. (`EventSource` would have the same limit.)
- ❌ In-memory streams would not work across several backend processes. Not a concern at Stubbi's size; a shared channel (PostgreSQL `LISTEN/NOTIFY`) would be the next step.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| **`EventSource` with a stream ticket** (ADR-006's first idea): `POST /api/notifications/stream-ticket` returns a random single-use ticket valid for 30 seconds; the stream URL carries it | Works, and `EventSource` reconnects by itself. But the ticket is a credential in a URL (limited by its short life, not removed), it is a second way to log in with its own store, expiry and single-use rules, and every reconnect needs a new ticket anyway, so the automatic reconnect is lost too |
| `EventSource` with the access token in the query string | The token would be written to access logs and browser history for its whole lifetime |
| `EventSource` with a cookie | The refresh cookie is limited to `/api/auth` on purpose (ADR-006). Widening it, or adding a second cookie, brings back the CSRF questions the header design avoids |
| Polling (ask every few seconds) | Simplest, but many wasted requests, a visible delay, and the roadmap asks for live updates |
| WebSocket (`ws`, Socket.IO) | Two-way, which Stubbi doesn't need, and a new dependency against ADR-002 |
