# Stubbi — Vision & Features

> **Status: draft.** This first version comes from the thesis abstract. Roles, lifecycle and features marked *proposed* get confirmed in [Roadmap Step 1](roadmap.md#step-1--technology-stack--architecture-skeleton). Each feature is specified in detail by the author before it is built, and this file is updated then.

## 1. The idea

Support requests usually arrive through scattered channels such as email, chat or a quick word in the hallway. Requests get lost, nobody knows who owns them, and requesters can't see progress.

**Stubbi** is a web-based ticket management system that turns each request into a **ticket** with a clear owner, status, priority and full history. Different user roles get the access they need to create, assign, track and resolve tickets.

> *Thesis abstract:* The thesis covers the design and development of a web-based ticket management system for organizing, tracking and resolving user support requests. The system supports creating, assigning, tracking and resolving tickets, and different user roles have appropriate levels of access and functionality.

## 2. Goals

| Goal | What it means in the product |
|---|---|
| One place for all requests | Every support request is a ticket with a unique number |
| Clear ownership | Every ticket has a status and, after triage, a team and an assignee |
| Visibility for requesters | Requesters follow progress and talk with support on the ticket |
| Efficient agents | Queues, filters, internal notes, notifications |
| Oversight | Admins manage the organisation and see reports |
| Security by design | Authentication, role-based and resource-level authorization, audit trail |

**Out of scope (for now):** billing, multi-tenant SaaS, native mobile apps, live chat.

## 3. Users & roles *(proposed)*

| Role | Who | Main capabilities |
|---|---|---|
| **Requester** | Employee or customer who needs help | Submit tickets, follow and reply on own tickets, attach files, confirm or reopen a resolution |
| **Agent** | Support staff member | Work tickets in their team queues, assign, change status and priority, public replies and internal notes |
| **Admin** | System administrator / support manager | Everything an agent can do, plus managing users, teams, categories and settings, and viewing reports |

```mermaid
flowchart LR
    R([Requester])
    A([Agent])
    AD([Admin])

    subgraph uc[Stubbi use cases]
        UC1[Submit ticket]
        UC2[Track own tickets]
        UC3[Reply and attach files]
        UC4[Triage and assign]
        UC5[Resolve tickets]
        UC6[Internal notes]
        UC7[Manage users, teams, categories]
        UC8[View dashboards and reports]
    end

    R --> UC1 & UC2 & UC3
    A --> UC3 & UC4 & UC5 & UC6 & UC8
    AD --> UC4 & UC5 & UC7 & UC8
```

## 4. Core concepts (glossary)

| Term | Meaning |
|---|---|
| **Ticket** | One support request: title, description, status, priority, category, requester, assignee, team |
| **Ticket number** | Human-friendly sequential ID (e.g. `#1042`); the internal ID is a UUID |
| **Status** | Where the ticket is in its lifecycle (see §5) |
| **Priority** | `Low`, `Medium`, `High`, `Urgent` |
| **Category** | What the ticket is about (e.g. *Hardware*, *Access request*); configured by admins |
| **Team (queue)** | Group of agents that owns a set of tickets |
| **Comment** | Public reply visible to the requester |
| **Internal note** | Comment visible only to agents and admins |
| **Attachment** | File uploaded to a ticket or comment |
| **Ticket event** | Immutable history entry (status changed, reassigned, …) |
| **Notification** | In-app or email message about a relevant change |

## 5. Ticket lifecycle *(proposed)*

```mermaid
stateDiagram-v2
    state "New" as New
    state "Open" as Open
    state "In Progress" as InProgress
    state "Waiting on Requester" as Waiting
    state "Resolved" as Resolved
    state "Closed" as Closed

    [*] --> New: Requester submits
    New --> Open: Agent triages and assigns
    Open --> InProgress: Agent starts work
    InProgress --> Waiting: Needs input from requester
    Waiting --> InProgress: Requester replies
    InProgress --> Resolved: Solution provided
    Resolved --> InProgress: Requester reopens
    Resolved --> Closed: Requester confirms or auto-close after N days
    Closed --> [*]
```

| Status | Meaning | Who moves it forward |
|---|---|---|
| New | Submitted, not yet triaged | Agent / Admin |
| Open | Triaged: team, priority and assignee set | Assignee |
| In Progress | Actively being worked on | Assignee |
| Waiting on Requester | Blocked on information from the requester | Requester (by replying) |
| Resolved | Solution provided, awaiting confirmation | Requester (confirm/reopen) or system (auto-close) |
| Closed | Final; read-only | — |

The service layer enforces transitions with a state machine, so an invalid transition is rejected no matter what the UI sends.

## 6. Feature catalogue *(draft)*

Priority uses MoSCoW: **Must** / **Should** / **Could**.

| ID | Feature | Short description | Priority | Roadmap step | Status |
|---|---|---|---|---|---|
| F-01 | Authentication | Login, logout, session refresh | Must | 3 | Planned |
| F-02 | Role-based access control | Role and resource-level permissions enforced in the API | Must | 3 | Planned |
| F-03 | Password reset | Reset via emailed one-time link | Should | 3 | Planned |
| F-04 | User management | Admin creates, edits and deactivates users and assigns roles | Must | 4 | Planned |
| F-05 | Teams & categories | Admin configures agent teams (queues) and ticket categories | Must | 4 | Planned |
| F-06 | Create ticket | Form with title, description, category, priority, attachments | Must | 5 | Planned |
| F-07 | Ticket lists | Role-specific lists with filters, sorting, pagination, search | Must | 5 | Planned |
| F-08 | Ticket detail & editing | View and update fields within permissions | Must | 5 | Planned |
| F-09 | Assignment | Self-assign, assign to agent/team, reassign | Must | 5 | Planned |
| F-10 | Status workflow | Lifecycle enforced by state machine | Must | 5 | Planned |
| F-11 | Ticket history | Audit trail of every change | Must | 5 | Planned |
| F-12 | Comments & internal notes | Public conversation plus agent-only notes | Must | 6 | Planned |
| F-13 | Attachments | Upload and download files with validation | Should | 6 | Planned |
| F-14 | In-app notifications | Notification centre with realtime updates | Should | 7 | Planned |
| F-15 | Email notifications | Emails on key ticket events | Should | 7 | Planned |
| F-16 | Dashboards | Role-specific overview pages and KPIs | Should | 8 | Planned |
| F-17 | Reports & export | Charts over time, CSV export | Could | 8 | Planned |
| F-18 | SLA & escalation | Due dates, breach warnings, escalation | Could | 9 | Candidate |
| F-19 | Knowledge base | Self-help articles for requesters | Could | 9 | Candidate |
| F-20 | i18n & dark mode | Multiple UI languages, theme switch | Could | 9 | Candidate |

## 7. Permissions matrix *(draft)*

The frontend hides what a user can't do, but **the API is the source of truth** and checks every request.

| Action | Requester | Agent | Admin |
|---|---|---|---|
| Create ticket | Own | On behalf of a requester | ✅ |
| View tickets | Own only | Own team queues and assigned to them | All |
| Public comment | On own tickets | ✅ | ✅ |
| Read / write internal notes | ❌ | ✅ | ✅ |
| Change status | Confirm or reopen own resolved ticket | ✅ | ✅ |
| Change priority / category | ❌ | ✅ | ✅ |
| Assign / reassign | ❌ | Within own teams | ✅ |
| Delete ticket | ❌ | ❌ | ✅ |
| Manage users, teams, categories | ❌ | ❌ | ✅ |
| View reports | ❌ | Own statistics | ✅ |

## 8. Open questions for the author

To settle in Step 1 or before the related feature is built:

1. **Registration:** can requesters sign up themselves, or do admins create all accounts? Is SSO (e.g. Microsoft / Google) needed?
2. **Roles:** is a separate *Manager / Team Lead* role needed between Agent and Admin?
3. **Organisation model:** one organisation, or several client companies whose requesters must not see each other?
4. **Language:** which UI language(s)?
5. **SLA:** are response and resolution deadlines part of the thesis scope?
6. **Channels:** web only, or should incoming emails also create tickets?
7. **Hosting:** where should the final version run for the thesis defence?
