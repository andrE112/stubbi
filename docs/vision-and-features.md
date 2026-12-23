# Stubbi — Vision & Features

> **Status: confirmed in Step 1.** Based on the author's answers in §9 (2026-09-15); the related ADRs were accepted on 2026-09-18. Each feature is still specified in detail by the author before it is built, and this file is updated then.

## 1. The idea

Support requests usually arrive through scattered channels such as email, chat or a quick word in the hallway. Requests get lost, nobody knows who owns them, and requesters can't see progress.

**The name** comes from *stub*: the part of a ticket or a postal receipt you tear off along the perforation and keep as proof that something was handed in. The app icon next to the name (in the sidebar, and on the login page's indigo panel) shows such a ticket with its stub (a dashed tear line between two notches, a postmark on the stub).

**Stubbi** is a web-based ticket management system for **one organisation**. Every request becomes a **ticket** with an owner, status, priority, deadline and full history. Each user role gets exactly the access it needs to create, assign, track and resolve tickets.

> *Thesis abstract:* The thesis covers the design and development of a web-based ticket management system for organizing, tracking and resolving user support requests. The system supports creating, assigning, tracking and resolving tickets, and different user roles have appropriate levels of access and functionality.

## 2. Goals

| Goal | What it means in the product |
|---|---|
| One place for all requests | Every support request is a ticket with a unique number |
| Clear ownership | Every ticket has a status and, once work starts, at least one assignee |
| Visibility for requesters | Requesters follow progress and talk with support on the ticket |
| Efficient support | Ticket lists with filters, internal notes, notifications, deadlines |
| Oversight | Admins manage accounts and settings and see reports |
| Security by design | Authentication, role-based and ownership checks in the API, audit trail |

**Out of scope:** self-registration, single sign-on (SSO), multiple organisations, creating tickets from email, UI languages other than English, cloud hosting, billing, native mobile apps, live chat.

## 3. Users & roles

Stubbi has three roles. **Admins create all accounts**; nobody can register themselves.

| Role | Who | Main capabilities |
|---|---|---|
| **Requester** | Employee who needs help | Submit tickets, follow and reply on own tickets, attach files, confirm or reopen a resolution |
| **Support** | Support staff member who solves tickets | See and work on all tickets, assign, change status and priority, public replies and internal notes |
| **Admin** | System administrator | Everything Support can do, plus managing user accounts, categories, SLA targets and viewing reports |

```mermaid
flowchart LR
    R([Requester])
    S([Support])
    AD([Admin])

    subgraph uc[Stubbi use cases]
        UC1[Submit ticket]
        UC2[Track own tickets]
        UC3[Reply and attach files]
        UC4[Assign tickets]
        UC5[Resolve tickets]
        UC6[Internal notes]
        UC7[Manage accounts, categories, SLA targets]
        UC8[View dashboards and reports]
    end

    R --> UC1 & UC2 & UC3
    S --> UC1 & UC3 & UC4 & UC5 & UC6 & UC8
    AD --> UC4 & UC5 & UC7 & UC8
```

### Account lifecycle

1. An admin creates the account (name, email, role). The person gets an **email with a link** to choose their password (valid 24 hours); the admin never sees a password ([ADR-012](adr/012-password-links-by-email.md)).
2. Accounts that still have a temporary password from before ADR-012 (e.g. the seeded demo requester) **must choose a new password** at the first login before doing anything else.
3. Users can change their own password in their profile. Every new password must be **at least 8 characters** and contain an upper-case letter, a lower-case letter, a digit and a special character.
4. **Forgot your password?** on the login page emails a link (valid 1 hour); the old password keeps working until a new one is set. An admin can also reset a password: the old one stops at once and the person gets a link (valid 24 hours). Neither touches two-factor login.
5. **Two-factor login** ([ADR-010](adr/010-two-factor-login.md)): Support and Admin must also set up a code from an authenticator app, right after their first password change and before anything else. Requesters may turn it on on their profile. If someone loses their phone and their recovery codes, an admin resets it and they set it up again.
6. Admins **deactivate** accounts instead of deleting them, so ticket history stays intact. Deactivated users can't log in.

## 4. Core concepts (glossary)

| Term | Meaning |
|---|---|
| **Ticket** | One support request: title, description, status, priority, category, requester, assignees |
| **Ticket number** | Sequential number shown as `#1042`; also used in URLs |
| **Status** | Where the ticket is in its lifecycle (see §5) |
| **Priority** | `Low`, `Medium`, `High`, `Urgent` |
| **Category** | What the ticket is about (e.g. *Hardware*, *Access request*); managed by admins |
| **Assignee** | A Support or Admin user working on the ticket. A ticket can have several, assigned one by one or through a group |
| **Group** | A team of Support/Admin users, e.g. "Network team". A ticket can be assigned to a whole group: its current members count as assignees |
| **Mention** | `@Name` in a comment: one of the ticket's participants (requester, assignees, people who wrote on it), a group (all its members), `@all` (every participant) or `@Support` / `@Admin` (every participant with that role) |
| **Comment** | Public reply, visible to the requester |
| **Internal note** | Comment visible only to Support and Admin |
| **Attachment** | File uploaded to a ticket or comment |
| **Ticket event** | Immutable history entry (status changed, reassigned, …) |
| **Notification** | In-app or email message about a relevant change |
| **SLA target** | Time allowed for the first response and for resolution, per priority (see §6) |
| **First response** | The first public comment by Support or Admin on a ticket |
| **Two-factor login** | Logging in with the password and a 6-digit code from an authenticator app on the phone (ADR-010). Required for Support and Admin |
| **Recovery code** | One of 10 one-time codes shown when two-factor login is set up: logs in once without the phone |
| **Team** | A group that a category sends its new tickets to (F-24). The groups are the teams; there is no separate kind of team |
| **Queue** | A team's active tickets that no person has taken yet. Taking one (or starting work on it) assigns a person; the team stays on the ticket |
| **Rating** | The requester's 1 to 5 stars (and an optional comment) for a ticket's solution, given once |
| **Article** | A help text in the knowledge base, in one ticket category. *Published* or a draft; *public* (requesters can read it) or *internal* (only Support and Admin) |

## 5. Ticket lifecycle

```mermaid
stateDiagram-v2
    state "New" as New
    state "In Progress" as InProgress
    state "Waiting on Requester" as Waiting
    state "Resolved" as Resolved
    state "Closed" as Closed

    [*] --> New: Ticket created
    New --> InProgress: Support starts work
    InProgress --> Waiting: Support asks for information
    Waiting --> InProgress: Requester replies
    InProgress --> Resolved: Support provides a solution
    Waiting --> Resolved: Support resolves
    Resolved --> InProgress: Requester reopens
    Resolved --> Closed: Requester confirms or 7 days pass
    New --> Closed: Closed as duplicate, invalid or cancelled
    InProgress --> Closed: Closed as duplicate, invalid or cancelled
    Waiting --> Closed: Closed as duplicate, invalid or cancelled
    Closed --> [*]
```

| From | To | Allowed for | Rule |
|---|---|---|---|
| — | New | Requester (for themselves), Support, Admin (for any requester) | Ticket created |
| New | In Progress | Support, Admin (any of them, assigned or not) | If no person is assigned (nobody at all, or only a group), the user who starts work becomes its assignee; a group stays. The history always shows who started it |
| In Progress | Waiting on Requester | Support, Admin | Requires a public comment saying what is needed |
| Waiting on Requester | In Progress | Requester (automatically, by commenting; from Step 6), Support, Admin | — |
| In Progress, Waiting on Requester | Resolved | Support, Admin | Requires a public comment describing the solution |
| Resolved | In Progress | Requester (own ticket) | Reopen; requires a comment saying why |
| Resolved | Closed | Requester (own ticket), system | The requester confirms, or the system closes the ticket automatically after 7 days |
| New, In Progress, Waiting on Requester | Closed | Support, Admin | Requires a close reason: *duplicate*, *invalid* or *cancelled* |

**Closed is final.** A closed ticket is read-only; the requester opens a new ticket if the problem comes back. The API enforces these transitions, so an invalid change is rejected no matter what the UI sends.

## 6. SLA (simple version)

Each priority has two targets that an admin can edit. This **default table** applies to every category, unless a category has **its own table** of the same shape ([ADR-013](adr/013-sla-per-category.md), see below). The defaults are:

| Priority | First response within | Resolution within |
|---|---|---|
| Urgent | 1 hour | 8 hours |
| High | 4 hours | 1 day |
| Medium | 8 hours | 3 days |
| Low | 1 day | 5 days |

- **Per category** ([ADR-013](adr/013-sla-per-category.md), 2026-12-01): an admin can give a category its own table (all four priorities, first response and resolution), for example faster times for *Security*. Its tickets get those times; every other category uses the default table. A new category table starts as a copy of the default one, and *Use the default times* removes it again. The *Categories* page marks such a category with *Own SLA*.
- When a ticket is created, Stubbi calculates its **response due** and **resolution due** times: the creation time plus the targets of its priority, from its category's own table if it has one, otherwise from the default table.
- **A priority or category change** calculates them again with the targets for the new priority and category, still **counted from the creation**: a ticket that waited two days and is then raised to *Urgent*, or moved to a category with faster times, is overdue at once. A deadline that was already met stays as it was (the first response was given, or the ticket was resolved). If both change in one edit, they are calculated once with both.
- **Editing the targets** (the default table or a category's) changes only what later tickets get (and tickets whose priority or category changes afterwards). Existing tickets keep their deadlines, so past figures never change after the fact.
- **The first response** is the first public reply by Support or Admin: a comment, or the note written with a status change. Internal notes don't count, nor does starting work without a word, nor a reply by the ticket's own requester (a Support user asking for help themself).
- The clock runs on calendar time, 24/7. There are no business hours and the clock never pauses, also not while the ticket waits on the requester.
- **Overdue** means: the ticket is still open (New, In progress or Waiting on requester), and either nobody has responded and the response deadline has passed, or the resolution deadline has passed. A resolved or closed ticket is never overdue: it has met or missed its deadlines already.
- Overdue tickets show an **Overdue** badge in the lists (the tooltip says which deadline); the ticket page shows both deadlines with *Met*, *Missed*, *Overdue* or the time left. The ticket list has an *Overdue only* filter, and the dashboard of Support and Admin an *Overdue* tile that links to it.
- **Only Support and Admin see deadlines.** For requesters they are a working tool of the team: the API leaves them out, and the *overdue* filter does nothing for them.
- Admins edit the targets on the *SLA* page, in hours (quarter hours are the finest step): first the default table, then one table per category that has its own, and *Add times for a category*. Each change is written to the audit log.
- No automatic escalation. The *Reports* page shows how many tickets met their targets: *first response on time* for the tickets created in the range (an open ticket past its deadline without a response counts as late; one closed without any response, such as a duplicate, is not counted), and *resolved on time* for the tickets resolved in it. The CSV export has both deadlines.

## 7. Feature catalogue

Priority uses MoSCoW: **Must** / **Should** / **Could**.

| ID | Feature | Short description | Priority | Step | Status |
|---|---|---|---|---|---|
| F-01 | Authentication | Login, logout, sessions | Must | 3 | Done |
| F-02 | Role-based access control | Role and ownership checks enforced in the API | Must | 3 | Done |
| F-03 | Password management | Change own password; since [ADR-012](adr/012-password-links-by-email.md) (2026-12-01) a new account and an admin's reset email a one-time link to choose the password (the admin never sees one), and *Forgot your password?* on the login page emails one too; the old password keeps working until the new one is set. Two-factor login is never changed by it | Must | 3–4, 12 | Done |
| F-04 | User management | Admin creates, edits and deactivates accounts and assigns roles | Must | 4 | Done |
| F-05 | Categories | Admin manages ticket categories | Must | 4 | Done |
| F-06 | Create ticket | Form with title, description, category and priority (the requester suggests one, default Medium; Support may change it later). Attachments come in Step 6 | Must | 5 | Done |
| F-07 | Ticket lists | Role-specific lists with filters that apply as soon as they are chosen (the search after a pause in typing, or with Enter; since Step 12), sorting (click a column heading; again for the other direction), pagination (since 2026-12-01 the list grows while scrolling, with a *Load more* button too, instead of *Previous* / *Next*), search. Times show as *2 hours ago*, the exact date in a tooltip. Since Step 9 the search finds words anywhere in a ticket's conversation, best match first (§9 *Knowledge base and full-text search*) | Must | 5 | Done |
| F-08 | Ticket detail & editing | View and update fields within permissions | Must | 5 | Done |
| F-09 | Assignment | Assign one or several active Support or Admin users (no limit; the API takes at most 100 per request as a safety bound), add or remove them. Someone whose account is deactivated while assigned may stay on the ticket. While *New* a ticket may have none; once work has started at least one stays | Must | 5 | Done |
| F-10 | Status workflow | Lifecycle from §5 enforced in the API | Must | 5 | Done |
| F-11 | Ticket history | Audit trail of every change | Must | 5 | Done |
| F-12 | Comments & internal notes | Public conversation plus Support-only notes. Comments, descriptions and status-change notes are written in **Markdown**, with a formatting toolbar and a *Write / Preview* switch like on GitHub. Comments are permanent (no editing or deleting). A requester's reply on a *Waiting on Requester* ticket moves it back to *In Progress*. No plain comments on a *Resolved* ticket (the requester confirms or reopens it) and none on a *Closed* one | Must | 6 | Done |
| F-13 | Attachments | Up to 5 files per comment (chosen, or dragged onto the text box or file picker, several at once), or on the ticket itself (when creating it, or later by whoever may edit its description). At most 10 MB each; images (PNG, JPEG, GIF, WebP), PDF, text/log/CSV, Word, Excel, PowerPoint and ZIP. Files are permanent. Files on internal notes are only for Support and Admin. **Pictures show inside the text:** a picture attached while writing is placed at the cursor and shows there; pictures not placed in the text show below it. Clicking one opens a large viewer with zoom and arrows to the ticket's other pictures. With two or more files, **Download all** saves them as one ZIP | Should | 6 | Done |
| F-14 | In-app notifications | A bell in the top bar with the number of unread notifications and a panel with the newest ones; a *Notifications* page with all of them. Each opens its ticket and is then read; *Mark all as read*. Who is told about what: see §9 *Notifications*. **Live:** an open ticket, a ticket list and the bell refresh by themselves when something changes ([ADR-009](adr/009-live-updates.md)) | Should | 7 | Done |
| F-15 | Email notifications | The same news as an email with a link to the ticket (never the text that was written), plus a confirmation to the requester for a new ticket. One switch on the profile page turns emails off; on by default. Sent over SMTP; in development and the demo Mailpit catches them | Should | 7 | Done |
| F-16 | Dashboards | The page everyone lands on after logging in, different per role: a requester sees what waits for them and what changed lately; Support their work (assigned to me, unassigned, the oldest active tickets); an admin the same plus an overview of all tickets by status, priority, category and person. It updates live | Should | 8 | Done |
| F-17 | Reports & export | A *Reports* page for admins: for a range of days (the last 7, 30 or 90 days, 12 months, or any two dates) the tickets created and resolved over time, totals, the average time to the first reply and to resolve, and the created tickets by priority and category. The range's tickets can be exported as a CSV file | Could | 8 | Done |
| F-18 | SLA (simple) | Deadlines from priority, overdue badges and filter, editable targets, compliance in the reports (§6); since [ADR-013](adr/013-sla-per-category.md) (2026-12-01) a category can have its own table of times | Should | 9, 12 | Done |
| F-19 | Knowledge base | Help articles in Markdown, written by Support and Admin, grouped by ticket category, public or internal, draft or published. A *Help* page with a search; matching articles suggested while a requester types a new ticket's title; a link to an article inserted into a reply. Comes with full-text search for articles and tickets (§9) | Could | 9 | Done |
| F-20 | Dark mode | Light and dark UI theme. It follows the computer's setting until *Light* or *Dark* is chosen in the account menu (or the sun/moon button on the login page is clicked); *System* goes back to following it. The choice is kept in the browser | Could | 9 | Done |
| F-21 | Groups | Admins create groups of Support/Admin users, rename them, activate and deactivate them, and add or remove members. On the *Groups* page Support can ask to join a group; a member of the group or an admin accepts or declines, and the person asking can withdraw. Members can add people directly and leave. A ticket can be assigned to whole groups (a live link: the group's current members count as assignees), and groups can be @-mentioned like people, as can `@all`, `@Support` and `@Admin` | Should | 6 | Done |
| F-22 | Profile statistics | Numbers on the profile page: for Support and Admin their active tickets, the tickets resolved and closed while they were on them (closed split by how they ended), average time to the first reply and to the solution, replies and notes written, and a weekly chart of closed tickets; for requesters their open tickets (with what waits for them) and how their tickets ended. Everyone sees their own; an admin sees anyone's by clicking their name anywhere in the app | Should | 6 | Done |
| F-23 | Satisfaction rating | The requester rates a solved ticket once with 1 to 5 stars and an optional comment. Support and Admin see it on the ticket; the *Reports* page shows the average and how many per star; the profile statistics show each Support person's average | Could | 9 | Done |
| F-24 | Team queues | A category can have a team (one of the groups): its new tickets are assigned to that team automatically. *My teams' queue* in the ticket list shows the active tickets of my teams that no person has taken yet, the most urgent first, with *Take it*. Queue sizes on the *Groups* page and the dashboard | Could | 9 | Done |
| F-25 | Two-factor login | Login with the password and a code from an authenticator app ([ADR-010](adr/010-two-factor-login.md)). Required for Support and Admin, who set it up before anything else; optional for requesters. QR code or key to set it up, 10 one-time recovery codes, admin reset for a lost phone | Could | 9 | Done |
| F-26 | Colour themes | Seven colour themes to choose from in the account menu, under *Theme*: *Blue Serenity*, *Berry Twilight*, *Cool Coastal Vibes*, *Dusk Harbor*, *Deep Sea*, *Legacy Lavender* (the app's first colours) and *Vintage Vibes*; *Blue Serenity* is the default. Each has a light and a dark version, so it works with F-20. The choice is kept in the browser, like light and dark, and also shows on the login page | Could | 12 | Done |
| F-27 | Who is online, ending sessions | The admin's *Users* list shows who has the app open right now (*Online*) and, for everyone else, when they were last active. An admin can end all sessions of another person (e.g. a lost laptop or a shared computer left logged in): they are logged out everywhere and log in again with their password. Audit-logged | Could | 12 | Done |
| F-28 | Audit log page | Admins read the audit log on a page of its own: when, who, what was done, to whom or what, and the details in words. Filters by action, person and days. Read-only: nobody can change or delete an entry in the app | Could | After 12 | Done |

## 8. Permissions matrix

The UI hides what a user can't do, but **the API is the source of truth** and checks every request.

| Action | Requester | Support | Admin |
|---|---|---|---|
| Create ticket | For themselves | For any requester | For any requester |
| View tickets | Own only | All | All |
| Edit title / description | Own ticket while *New* | ✅ | ✅ |
| Public comment | On own tickets, except while *Resolved* | ✅ | ✅ |
| Attach files | With own comments; to own ticket while *New* | ✅ | ✅ |
| Read / write internal notes | ❌ | ✅ | ✅ |
| Change status | Per lifecycle §5 (reopen / confirm) | Per lifecycle §5 | Per lifecycle §5 |
| Change priority / category | ❌ | ✅ | ✅ |
| Assign / reassign (several assignees) | ❌ | Self or any active Support or Admin users | ✅ |
| Assign a ticket to a group | ❌ | Any active group | ✅ |
| @-mention participants, groups, `@all`, `@Support`, `@Admin` | ✅ (the requester only in public comments) | ✅ | ✅ |
| See groups and their members | Names of the active groups (for @-mentions); members only of the groups on own tickets | ✅ (*Groups* page) | ✅ |
| Create, rename, (de)activate groups; remove any member | ❌ | ❌ | ✅ |
| Add someone to a group | ❌ | As a member of the (active) group | ✅ |
| Ask to join a group / withdraw the request / leave | ❌ | ✅ | ✅ |
| Accept or decline a request to join | ❌ | As a member of the group | ✅ |
| Delete ticket | ❌ | ❌ | ✅ |
| See deactivated categories (to filter older tickets) | ❌ | ✅ | ✅ |
| Manage accounts, categories, SLA targets | ❌ | ❌ | ✅ |
| Two-factor login | Optional: turn it on and off | Required (can't turn it off) | Required (can't turn it off) |
| New recovery codes for oneself | When two-factor login is on | ✅ | ✅ |
| Reset someone's two-factor login (lost phone) | ❌ | ❌ | ✅, never their own |
| See SLA deadlines, the Overdue badge and filter | ❌ | ✅ | ✅ |
| See profile statistics | Own | Own | Own and everyone's (click a name) |
| Read notifications, mark them as read, switch emails on or off | Own | Own | Own |
| Dashboard | Own tickets | Own work | Own work and the overview of all tickets |
| View reports and export tickets as CSV | ❌ | ❌ (own statistics on the profile) | ✅ |
| Read the audit log | ❌ | ❌ | ✅ (nobody can change it) |
| Take a ticket (assign oneself while no person is assigned, e.g. from a team's queue) | ❌ | ✅ | ✅ |
| Give a category a team (where its new tickets go) | ❌ | ❌ | ✅ |
| Rate the solution (once, 1–5 stars) | Own ticket while *Resolved* or up to 14 days after it was closed as solved | ❌ | ❌ |
| See a ticket's rating | Own tickets | ✅ | ✅ |
| Read help articles | Published public ones | All, also drafts and internal ones | All, also drafts and internal ones |
| Write and edit help articles, publish them, mark them internal | ❌ | ✅ | ✅ |
| Delete a help article | ❌ | ❌ | ✅ |
| Link a help article in a reply | ❌ | Published ones; in a public reply only public ones | Published ones; in a public reply only public ones |

A user who tries to open a ticket they may not see gets **404 Not Found**, not 403, so they can't tell whether the ticket exists. The same goes for a draft or internal help article opened by a requester.

## 9. Decisions log

Answers from the author (2026-09-15) to the questions raised in Step 0:

| # | Question | Decision |
|---|---|---|
| 1 | Self-registration or admin-created accounts? SSO? | Admins create all accounts. No SSO. |
| 2 | Extra role? | Three roles: **Requester**, **Support** (solves tickets), **Admin** |
| 3 | One or several organisations? | One organisation |
| 4 | UI language(s)? | English only |
| 5 | SLA in scope? | Yes, the simple version (§6) |
| 6 | Web only or also email-to-ticket? | Web only |
| 7 | Where does the app run for the defence? | On the author's laptop with Docker Compose |

Follow-up decisions made in Step 1 for simplicity, accepted by the author together with the ADRs (2026-09-18):

- **No teams/queues.** With one organisation and one Support role, every Support user sees all tickets. Teams can come back as a Step 9 candidate if needed.
- **Five statuses** instead of six: the draft's *Open* status was dropped, because being assigned is already shown by the assignee field.
- ~~**No password reset by email.** Admins set a temporary password instead, which fits admin-managed accounts.~~ Replaced on 2026-12-01 by [ADR-012](adr/012-password-links-by-email.md): passwords are set through emailed one-time links, admins never see a password, and the login page has *Forgot your password?*. Asking for a link changes nothing until the password is actually set, so nobody can be locked out by someone else asking.

Decisions for Step 6 (comments and attachments), from the author (2026-11-03):

- **Attachments:** at most 10 MB per file and 5 files per comment. Allowed: images (PNG, JPEG, GIF, WebP), PDF, plain text/log/CSV, Word, Excel, PowerPoint and ZIP.
- **Comments and files are permanent.** Like an email thread, nothing can be edited or deleted afterwards, so the conversation can always be trusted. Admins can still delete a whole ticket.
- **Resolved tickets:** the requester either confirms the solution or reopens the ticket with a comment. There is no plain comment in between, so a status change is always deliberate.
- **Closed is final**, also for comments and internal notes.

Follow-up decisions (2026-11-04):

- **Markdown formatting** for comments, descriptions and status-change notes, shown with `react-markdown`. Toolbar: heading, bold, italic, quote, code, link, bulleted, numbered and task lists, and a paperclip that opens the file picker. A *Preview* tab shows the result before sending. A single line break stays a line break, as in GitHub comments. Raw HTML in the text is never shown, and images from other websites are not loaded (only their description).
- **Keyboard shortcuts** in the Markdown editor, the same as on GitHub: Ctrl+B bold, Ctrl+I italic, Ctrl+K link, Ctrl+E code, Ctrl+Shift+. quote, Ctrl+Shift+7 numbered list, Ctrl+Shift+8 bulleted list, Ctrl+Enter submits (Cmd on a Mac). The tooltips show them. Ctrl+Z / Ctrl+Y undo and redo typing and formatting alike, since formatting goes through the browser's own text input.
- **Several assignees** per ticket, no limit. Any Support or Admin user may change the status, assigned or not; the history shows who did it. While *New* a ticket may have no assignee; after work has started at least one must stay.
- **@-mentions:** typing `@` in a comment or status note suggests the ticket's participants: the requester, the assignees and everyone who has written on the ticket (in an internal note without the requester). Click, Tab or Enter completes the name. A mention is stored with the person's user ID and shown highlighted; Step 7 will notify mentioned people.
- **Centred screens and sorting by column headings** (2026-11-07): every screen's content (tables, forms, cards) sits in the middle of the window; text inside stays left-aligned. Every table sorts by clicking a column heading, and a second click turns the order around; an arrow and `aria-sort` show the current sort. It is one reusable feature for all tables, current and future (docs/architecture.md §6 "Sortable tables"). Ticket list: every column, including the new *Created* column; *Assignees* sorts by the first name shown, unassigned tickets last. The *Sort by* / *Order* dropdowns were removed. Users: Name, Email, Role, Status, Created. Categories: Name, Status.
- **Dark mode** (2026-11-07): a sun/moon button in the header, next to *Log out* and also on the login page. It shows what a click switches to (a moon in the light theme, a sun in the dark one) and flips the theme at once. Until it is first clicked, the app is light or dark as the computer is set. The choice is remembered in this browser (not in the account, so it works before logging in; another browser starts by following its computer again). There is no button back to "follow the computer". (Since Step 12 the theme is chosen in the account menu as *System*, *Light* or *Dark*, so *System* goes back to following the computer; the sun/moon button stays on the login page.) Every text keeps at least 4.5:1 contrast in both themes. The picture viewer stays dark in both.
- **Colour themes** (F-26, 2026-12-01): the author compared popular palettes from coolors.co and colorhunt.co on the running app and chose seven, in this order: *Blue Serenity*, *Berry Twilight*, *Cool Coastal Vibes*, *Dusk Harbor*, *Deep Sea*, *Legacy Lavender* (the colours before themes) and *Vintage Vibes*. The default is *Blue Serenity* (the author's choice, 2026-12-01; until then it was *Legacy Lavender*). In the account menu they are seven round swatches on one line, each showing the theme's whole palette as stripes (chosen from four designs, so the menu stays short on a small screen). Everyone picks one for themselves in the account menu. Only backgrounds, borders and the accent change; text and the status colours stay, so their meaning and contrast stay. Where a palette's own colour was too light or too bright for readable text, a slightly deeper shade of it is used.
- **The Users page** (F-27, 2026-12-01): a slim list (avatar, name with email, role, online or last active, joined), and a panel that slides in from the right when a row is clicked, with the person's details and every action (chosen from four designs). New: who is online, when someone was last active, and *End all sessions*. *Online* means the app is open in a visible tab (its live stream, ADR-009); *last active* comes from the person's newest login or session refresh, so it is exact to about 10 minutes and needs nothing new stored. Ending sessions works like a password reset: the refresh tokens are revoked, and a page still open stops working within the access token's 10 minutes (ADR-006).
- **The audit log page** (F-28, 2026-12-23): the log was written from Step 4 on but could only be read in the database. *Audit log* in the admin menu shows it, the newest entries first, sorted by *When*, *Done by* or *Action*. It covers what the log covers: accounts, passwords and two-factor login, groups and their members, categories, SLA times, and deleted tickets and articles. What happens on a ticket is in that ticket's own history (F-11).
- **Profile statistics** (F-22, 2026-11-07): the *Profile* page shows the person's numbers, all time unless stated.
  - **Support and Admin** (their tickets are the ones assigned to them, personally or through a group they are in):
    - *Now:* active tickets (New, In progress, Waiting on requester) and how old the oldest is.
    - *Results:* tickets **resolved** while they were on the ticket, whoever pressed *Resolve*, and how many of those the requester reopened afterwards; tickets **closed** while they were on them, split into *solved, confirmed by the requester*, *solved, closed automatically after 7 days*, *duplicate*, *invalid* and *cancelled*.
    - *Speed:* average time from creation to the first public reply by Support or Admin (the requester's own comments don't count), and from creation to the first time it was resolved.
    - *Activity:* public replies and internal notes they wrote, and a chart of their tickets closed per week over the last 12 weeks (with the same numbers as a table).
  - **Requesters:** their open tickets by status, with *Waiting on you* highlighted and linking to those tickets; tickets raised, how the closed ones ended (same split as above) and how often they reopened a resolved ticket.
  - **Who was on a ticket** when it was resolved or closed is recorded at that moment (its personal assignees and the members of its groups then), because groups are a live link: joining or leaving a group later doesn't change anyone's past numbers. Tickets resolved or closed before this feature use the people on them when it was introduced.
  - **Who sees what:** everyone their own. For an admin, every person's name in the app is a link to that person's profile with their numbers (`/users/:id`): the Users list, a ticket's requester, *created by* and assignees (also group members), comment authors, the history, file uploaders and group members. Support and requesters see names as plain text.
- **Dashboards and reports** (F-16, F-17, 2026-11-14):
  - **The dashboard is the home page.** Logging in lands on it; the menu calls it *Dashboard*. The line that says whether the API and its database answer moved to the bottom of the page.
  - **Requester:** how many of their tickets are open and how many wait for their answer (highlighted when there are any), a short list of the waiting ones and of the most recently updated ones.
  - **Support:** their active tickets (assigned by name or through a group, the most urgent first), the active tickets nobody is assigned to (highlighted when there are any), and the oldest active tickets. *Active* means New, In progress or Waiting on requester, as in the profile statistics.
  - **Admin:** the same as Support, since admins can be assigned too, plus *All tickets now*: the open tickets by status (the closed ones as a number below, since that total only grows and would dwarf the rest as a bar), the active ones by priority, by category and per person (every active Support user, also with 0; an admin only when they have tickets; those not assigned to anyone; and, when there are any, those assigned only to deactivated accounts or to a group without members). If the overview can't be loaded, the rest of the dashboard still shows.
  - **Short lists** show 5 tickets and link to the ticket list with the same filter. For that the ticket list's *Status* filter got the choice *Active (not resolved or closed)*, so "Show all 7" opens exactly those 7. They are ordinary ticket lists, so the API decides here too which tickets someone may see.
  - **Reports** are for admins. One row of filters at the top decides the range for everything below it: four presets (the last 7, 30 or 90 days, the last 12 months; 30 days to start with; "12 months" is this month so far and the eleven before it, so the time line starts with a whole month) and two date fields for any other range, at most two years. The range is in the page's address, so a link or a reload shows the same report.
    - *Created:* tickets created in the range. *Resolved:* tickets resolved in the range whose solution still stands (a reopened ticket is not counted until it is resolved again). *Closed without a solution:* closed in the range as duplicate, invalid or cancelled.
    - *Average time to the first reply* is counted over the tickets created in the range, *average time to resolve* over those resolved in it; both as in the profile statistics.
    - The time line counts per day for up to 31 days, per week (from Monday) up to half a year, per month beyond. The first and the last week or month can cover fewer days than the others; the page says so. Days are calendar days in UTC, like the ticket list's date filter.
  - **CSV export:** one row per ticket created in the range, oldest first: number, title, status, priority, category, requester, assignees, groups, and when it was created, first replied to, resolved and closed (UTC), with the close reason. The file opens in Excel and other spreadsheets. Text a spreadsheet would run as a formula (a title starting with `=`, `+`, `-` or `@`) gets a single quote in front, so opening the file can't do anything.
  - **Charts** are our own: bars with every number printed next to them, and a line chart with a legend, a tooltip that follows the pointer (or the arrow keys) and the same numbers as a table. No chart library.
- **Two-factor login** (F-25, [ADR-010](adr/010-two-factor-login.md), accepted 2026-11-20):
  - **Codes from an authenticator app** (Microsoft Authenticator, Google Authenticator, Aegis, a password manager…): a 6-digit code that changes every 30 seconds (TOTP). Set up by scanning a QR code, or by typing the key shown under it.
  - **Who:** required for Support and Admin, because they can read every ticket and internal note. After the first password change they go straight to the setup page, and nothing else opens until it is done. Requesters may turn it on (and off) on their profile page.
  - **Logging in:** email and password, then the code. The code step has 5 minutes and 5 tries; after that, the password again. A code works only once.
  - **Recovery codes:** 10 one-time codes, shown once when it is switched on (they can be saved as a text file). Each logs in once in place of the app's code. New ones can be made on the profile page (with the password and a current code); the old ones then stop working. The profile shows how many are left.
  - **Lost phone:** with a recovery code the person gets in. Without one, an admin resets their two-factor login on the *Users* page (never their own); they are logged out everywhere and set it up again at the next login.
  - **Demo:** the demo Support and Admin accounts use the documented key `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP` (README), so the laptop demo and the end-to-end tests can make their codes.
  - Turning it on and off, a reset and every used recovery code are written to the audit log.
- **Team queues** (F-24, 2026-11-15):
  - **The groups are the teams.** No new kind of team: members, requests to join and @-mentions stay as they are, and the menu keeps calling them *Groups*.
  - **Routing by category.** An admin can give each category a team (*Categories* page). A new ticket in that category is assigned to that team at once; the history shows it as done by the system. A category without a team, or whose team was deactivated or has no members, leaves new tickets unassigned as before (a team nobody is in would hide them: they would be in nobody's queue, and no longer *Unassigned*). Routing happens only when a ticket is created: changing a ticket's category later, or a category's team, doesn't move existing tickets.
  - **My teams' queue** is a view of the ticket list for Support and Admin: the active tickets (New, In progress, Waiting on requester) assigned to a group I am in that no person has taken yet, the most urgent first and, among equally urgent ones, the one waiting longest. Each row has **Take it**: it assigns me personally, the team stays on the ticket, and the ticket opens. If someone was quicker, the row says who. The ticket page has the same button while no person is assigned.
  - **Starting work takes the ticket** too: the person who starts work on a ticket that has no person yet becomes its assignee, also when a group is assigned. (Before, only a ticket with nobody at all, no person and no group, got the person starting it.)
  - **Where the queue shows:** its size on each group's card on the *Groups* page, and a *My teams' queue* tile and short list on the dashboard of Support and Admin.
  - **Notifications don't change:** a new ticket is still announced to every active Support user, routed or not.
  - **Support still sees every ticket.** Queues only help to focus; the permission rules are unchanged.
- **Satisfaction rating** (F-23, 2026-11-15):
  - **1 to 5 stars** ("Very unhappy" to "Very happy") and an optional comment of up to 1,000 characters.
  - **Who and when:** only the ticket's requester, and **once**: a rating can't be changed. It is offered on the ticket page while the ticket is *Resolved* (next to *Confirm solved* and *Reopen*) and after it was closed as solved (confirmed, or closed automatically after 7 days) for 14 more days. A ticket closed as a duplicate, invalid or cancelled had no solution and is never rated. A rating given while *Resolved* stays if the requester reopens the ticket afterwards.
  - **Who sees it:** the requester their own rating; Support and Admin every rating, on the ticket page and as an entry in its history ("Rita rated the solution ★★★★☆").
  - **Reports:** a *Satisfaction* section with the average and how many ratings got 1, 2, … 5 stars, for the ratings given in the range (whenever the ticket was created). The CSV export has the rating and its comment.
  - **Profile statistics:** for Support and Admin the average rating of the tickets resolved while they were on them (the same people who get the credit for resolving it, see *Profile statistics*); everyone on such a ticket shares its rating.
- **Knowledge base and full-text search** (F-19, 2026-11-15):
  - **Articles** have a title, a text in Markdown (the same editor and display as comments, without attached files) and one of the ticket categories. A new article needs an active category; an article keeps its category when that is deactivated later.
  - **Support and Admin both write**, edit and publish. Only an admin deletes an article; the audit log keeps its title. The article page shows when it was last changed and by whom.
  - **Drafts and internal articles.** An article starts as a draft and is only for Support and Admin until it is published. An *internal* article (for example how to reset a server) stays for Support and Admin even when published, like an internal note. Requesters see published public articles only; any other article answers "not found" for them.
  - **The *Help* page** (in the menu for everyone) lists the articles grouped by category, with a search box; search results are listed best match first, each with its category. Support and Admin see badges for drafts and internal articles and a *Write an article* button.
  - **Suggestions on the New ticket form.** While the title is typed (from 3 characters, after a short pause), up to 3 published public articles appear below it under *Maybe this helps*. A title is a sentence, so an article only needs to share some of its words; those sharing the most come first, and those of the chosen category before the others. They open in a new tab, so nothing typed is lost, and the ticket can still be sent as usual.
  - **A link in a reply.** Support and Admin have a book button in the comment editor: it searches the published articles and inserts a Markdown link at the cursor. In a public reply it offers only public articles, so the requester can always open the link; in an internal note internal ones too.
  - **Searching with English language rules.** Words are matched by their stem, so "keyboards" finds "keyboard" and "printing" finds "print"; common words such as "the" or "is" are left out. A word of 3 or more letters also matches as the start of a longer one ("keyb" finds "keyboard"), which helps while typing; shorter ones must match whole, or "a" would find everything. On the Help page and in the link search every word must appear in the article; the title counts more than the text.
  - **Ticket search** (the ticket list's search box) finds the words in the title, the description and the comments. Internal notes are searched only for Support and Admin, so a requester can't find a ticket by a word in a note they can't read. Every word must appear somewhere in the ticket, not necessarily in the same comment. The number (`1042`) and a part of the title still work as before. With a search the best match comes first (words in the title or description count more than words in comments), until a column heading is clicked. A search lists at most the 1,000 best matches by words, which is more than anyone looks through.
- **Notifications** (F-14, F-15, 2026-11-12):
  - **Who is told about what.** "Everyone on the ticket" means the requester and everyone assigned, personally or through a group (its members at that moment).

    | What happened | Who is told | Email |
    |---|---|---|
    | A new ticket | Every active Support user (nobody is assigned yet). Admins are not | No email to the team. The requester gets one that confirms the ticket arrived |
    | Support creates a ticket for someone | That person, and the other Support users | To that person |
    | People or groups are assigned | The people added, and the current members of an added group. Being taken off is not announced | ✅ |
    | A public reply | Everyone on the ticket | ✅ |
    | An internal note | Everyone assigned. Never the requester | ✅ |
    | The status changes (also resolved, closed, reopened) | Everyone on the ticket. The requester's sentence says what they should do ("needs your answer", "please confirm the solution") | ✅ |
    | A ticket is closed automatically after 7 days | Everyone on the ticket, with no person named | ✅ |
    | An @-mention | The people it stands for (below) | ✅ |

  - **Never the person who did it,** only active accounts, and nobody who may not open the ticket: someone who was assigned as Support and has since become a requester stays on the ticket's list, but hears nothing more about it.
  - **One notification per person per event.** Someone who is on the ticket *and* mentioned gets the mention, as the more specific news. A requester's answer that puts a waiting ticket back to *In progress* is told as the reply it is, not as a status change as well.
  - **Mentions** are read from the mention's address (the ID), never from the name in the text, which anyone can type. A person is only told if they take part in the ticket (the requester, everyone assigned, everyone who has written on it); a group mention reaches the group's current members, if the group is active; `@all` reaches everyone taking part, `@Support` and `@Admin` those of them with that role. Whoever may not read the text is never told: in an internal note that is everyone who is not Support or Admin.
  - **The bell** shows the newest 8; the *Notifications* page all of them, 20 per page. Opening one goes to its ticket and marks it as read. Notifications are kept; a deleted ticket takes its notifications with it.
  - **Live updates.** While the app is open, the server tells it when a ticket the person may see has changed, or when they were notified; the page then loads its data again. So a reply appears on an open ticket, a new ticket in the list and a new number on the bell, without reloading. Only the ticket's number travels this way, never its content. A tab in the background catches up when it is shown again. What someone is typing stays as it is, with one exception: if the change takes away their right to comment (the ticket was resolved or closed in that moment), the comment form goes, as it would after reloading the page.
  - **Emails** say what happened and link to the ticket. They never contain the comment itself, so nothing confidential travels by email and everyone reads it in Stubbi, behind the permission checks. One switch on the profile page (*Email me when something happens on my tickets*), on for new accounts; the bell stays on either way. A failed email is logged and never fails the action that caused it.
- **Groups** (2026-11-05): admins manage groups of Support/Admin users (name, active, members). Support asks to join on the *Groups* page; members of the group or an admin accept or decline; the person asking can withdraw; members can add people directly and leave. Only open requests are kept. Assigning a ticket to a group is a **live link**: whoever is in the group now counts as an assignee, so joining or leaving a group changes who works on its tickets; the ticket shows the group with its current members. Once work has started, a ticket keeps at least one person or group. A deactivated group stays on its tickets but can't be assigned, mentioned or joined; deactivating it drops its open requests. Someone whose role becomes Requester leaves all groups. Changes to members are written to the audit log.
- **Group and role mentions:** typing `@` also offers every active group, `@all` (everyone taking part in the ticket), `@Support` and `@Admin` (everyone taking part with that role). Requesters may use them too. In an internal note the requester is never meant. Step 7 will notify the people behind a mention.
- **Drag and drop:** several files can be dropped at once onto the text box or a file picker. New files are added to the ones already chosen, and each can be removed again.
- **Pictures in the text** (2026-11-05): a picture (PNG, JPEG, GIF, WebP) added to a comment or a new ticket's description, by dropping it or with the file picker, is written into the text at the cursor as `![name](attachment:name)` and shows there, also in the *Preview* tab. Pictures not placed in the text (older comments, or a deleted line) show as small pictures below it. Every file, pictures too, also stays in the file list with its name, size and download button. Two different files with the same name get "name (2).png" and so on, since a placed picture is found by its name. Removing a chosen picture before sending takes its line out of the text again. A picture is loaded only when it comes near the visible part of the page, so long tickets don't load every picture at once.
- **Download all** (2026-11-05): a comment's files sit under a line with a small "Files (3)" heading; the ticket's own files are under the *Files* section. From two files on, a *Download all* button saves them together as one ZIP ("ticket-24-files.zip", "ticket-24-comment-7-files.zip"). The browser fetches each file with the normal permission check and packs them itself (`fflate`); files with the same name become "name (2).png" inside the ZIP.
- **Picture viewer:** clicking a picture opens it over the page, taking most of the screen, with the page dimmed behind it. Zoom with the − / + buttons or keys, the mouse wheel or a pinch (100% = fits the screen, from 25% to 800%; a zoomed picture scrolls). The arrows at the sides and the ← / → keys go through all pictures of the ticket in page order (description first, then the comments), with a counter like "2 / 5"; after the last comes the first. Escape or the × at the top right closes it. A download button is in the viewer too.

## 10. Non-functional requirements

| Area | Requirement |
|---|---|
| Security | OWASP Top 10 aware; strong password hashing (Argon2id); short-lived access tokens with rotating refresh tokens in httpOnly cookies; two-factor login (TOTP) required for Support and Admin; every permission checked in the API; login rate limiting; audit trail for ticket and admin changes |
| Usability | English UI; clear empty, loading and error states; usable from 360 px phone width up to desktop, optimised for desktop |
| Accessibility | Target WCAG 2.1 AA: keyboard navigation, visible focus, labelled form fields, sufficient contrast (text 4.5:1, field edges and focus rings 3:1, in both themes), a title per page, errors and new notifications announced to screen readers, no sideways scrolling at 360 px. Reviewed in Step 10 (2026-11-22); the shared patterns are in docs/architecture.md §6 "Accessibility" |
| Browsers | Current versions of Chrome, Edge and Firefox |
| Performance | Ticket list and detail responses under 500 ms with 10,000 tickets on the demo laptop; all lists paginated |
| Capacity assumption | One organisation, up to about 500 users, 50 Support staff and tens of thousands of tickets |
| Portability | The whole system starts with one Docker Compose command and works **offline** (no CDN fonts or scripts) |
| Data | Versioned database migrations; data persists in a Docker volume; backup and restore script |
| Maintainability | TypeScript strict mode, linting, automated tests in CI, minimal dependencies ([ADR-002](adr/002-minimal-dependencies.md)), docs updated with every change |
