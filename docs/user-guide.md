# Stubbi — User Guide

This guide explains how to use Stubbi, one role at a time. It describes what you see in the app. The rules behind it (who may do what, and why) are in [Vision & features](vision-and-features.md); how to install and run Stubbi is in the [Operations guide](operations-guide.md).

- [1. Logging in](#1-logging-in)
- [2. Finding your way around](#2-finding-your-way-around)
- [3. A ticket's life](#3-a-tickets-life)
- [4. Requester](#4-requester)
- [5. Support](#5-support)
- [6. Admin](#6-admin)
- [7. Writing comments](#7-writing-comments)
- [8. Notifications](#8-notifications)

## 1. Logging in

There is no sign-up page: an **admin creates every account**. You get an **email with a link** to choose your password (it works once, for 24 hours). A password needs at least 8 characters, with an upper-case letter, a lower-case letter, a digit and a special character.

1. Open Stubbi and enter your email and password.
2. **An older account with a temporary password** (e.g. the demo requester) must choose a new password at the first login, before anything else.
3. **Support and Admin** set up **two-factor login** next (requesters may turn it on later on their *Profile*):
   1. Enter your password again.
   2. Scan the QR code with an authenticator app on your phone (Microsoft Authenticator, Google Authenticator, Aegis, a password manager…), or type the key shown under it.
   3. Type the 6-digit code the app shows.
   4. Save the **10 recovery codes** (*Save as a text file*). Each one logs you in once without your phone.
4. From then on, every login asks for the password and then the current code from the app (or one recovery code). The code step has 5 minutes and 5 tries; after that, start again with the password.

**Forgot your password?** Use *Forgot your password?* on the login page: you get an email with a link to choose a new one (it works for 1 hour). Until you use it, your old password keeps working, so if you didn't ask for the email, just ignore it. Choosing a new password logs you out everywhere; your two-factor login stays as it is, so the next login still asks for your code. **Lost your phone and your recovery codes?** Ask an admin to reset your two-factor login; you set it up again.

Your name at the top right opens the **account menu**: your *Profile*, the **theme** (*System* follows your computer, or choose *Light* or *Dark*), the **colours** (seven colour themes as round swatches on one line, each showing its whole palette; point at one for its name; *Blue Serenity* until you choose) and *Log out*, which ends your session. The theme and the colours are remembered in this browser, also on the login page. Before you log in, the sun/moon button at the top right of the login page switches the theme.

## 2. Finding your way around

The **sidebar** on the left shows only what your role can use (on a narrow screen it opens from the menu button ☰ at the top left). *New ticket* is the button at its top, and next to *Tickets* or *My tickets* is the number of active tickets (new, in progress or waiting):

| Menu item | Requester | Support | Admin |
|---|---|---|---|
| **Dashboard** (the home page after logging in) | ✅ | ✅ | ✅ |
| **My tickets** / **Tickets** | My tickets | Tickets | Tickets |
| **New ticket** | ✅ | ✅ | ✅ |
| **Groups** | | ✅ | ✅ |
| **Users**, **Categories**, **Reports**, **SLA**, **Audit log** (under *Admin*) | | | ✅ |
| **Help** (the knowledge base) | ✅ | ✅ | ✅ |
| **Profile** (in the account menu) | ✅ | ✅ | ✅ |

The bell at the top right shows your unread notifications (section 8). Pages update by themselves when something changes: a new reply appears on an open ticket without reloading.

## 3. A ticket's life

Every ticket has a number (`#1042`) and one of five statuses:

```mermaid
stateDiagram-v2
    state "New" as New
    state "In Progress" as InProgress
    state "Waiting on Requester" as Waiting
    state "Resolved" as Resolved
    state "Closed" as Closed

    [*] --> New: requester (or Support) creates it
    New --> InProgress: Support clicks "Start work"
    InProgress --> Waiting: Support clicks "Ask requester"
    Waiting --> InProgress: requester replies
    InProgress --> Resolved: Support clicks "Resolve"
    Waiting --> Resolved: Support clicks "Resolve"
    Resolved --> InProgress: requester clicks "Reopen"
    Resolved --> Closed: requester clicks "Confirm solved", or after 7 days
    New --> Closed: Support clicks "Close as…"
    InProgress --> Closed: Support clicks "Close as…"
    Waiting --> Closed: Support clicks "Close as…"
```

- **The ticket page** has two columns on a wide screen: the description, files, activity and the comment box on the left, the details (and, for Support and Admin, the deadlines) on the right; on a narrow screen the details come first. Support and Admin see the assignees in a bar right under the title, with *Assign to me* and *+ Add*. The activity is a timeline: changes are short grey lines, comments are cards with the writer's initials.
- The buttons on a ticket page are always the ones you may use right now. *Close as…* and *Delete* wait behind the **…** button at the end of the row. *Ask requester*, *Resolve* and *Reopen* need a comment that says what is needed, what solved it or why it is not solved.
- **Closed is final.** A closed ticket can only be read. If the problem comes back, open a new ticket.
- Comments and files can't be edited or deleted after sending, like an email thread.

## 4. Requester

A requester is an employee who needs help. You see only your own tickets.

**Open a ticket.** *New ticket* → a title, a description, a category and the priority you suggest (Medium unless it's more urgent). While you type the title, *Maybe this helps* may suggest help articles; they open in a new tab, so nothing you typed is lost. You can attach files (section 7). *Create ticket* sends it, and an email confirms it arrived.

**Follow your tickets.** The *Dashboard* shows how many of your tickets are open and which ones **wait for your answer** (marked *Your turn*). *My tickets* lists all of them, with a search box, filters and sortable columns (click a heading, click again for the other direction).

**Answer a question.** When Support needs something from you, the ticket is *Waiting on Requester*. Write a comment: your reply moves the ticket back to *In Progress* automatically.

**Check the solution.** When the ticket is *Resolved*, read the solution and choose:

- **Confirm solved**: the ticket is closed. If you do nothing, it closes by itself after 7 days.
- **Reopen**: say why it isn't solved; the ticket goes back to Support.

**Rate the solution.** On a resolved ticket (and up to 14 days after it was closed as solved) you can give 1 to 5 stars and an optional comment, once. It can't be changed afterwards.

**Edit your ticket.** While it is still *New*, you can change its title and description, and add files.

**Help.** The *Help* page lists the published help articles by category, with a search. Many questions are answered there before a ticket is needed.

## 5. Support

Support solves tickets. You see **all** tickets, including internal notes.

**Your dashboard** shows your active tickets (assigned to you or to one of your groups, the most urgent first), the tickets nobody is assigned to, your teams' queue, overdue tickets and the oldest active tickets. Each short list links to the full list.

**The ticket list** (*Tickets*) has tabs: *All*, *Assigned to me*, *Unassigned* and *My teams' queue*, plus a search over titles, descriptions and comments, and filters for status, priority, category, created date and *Overdue only*. A filter applies as soon as you choose it; the search starts when you stop typing for a moment (or press Enter); *Clear* removes them all. Each row opens its ticket with a click anywhere on it. Times read *2 hours ago* or *yesterday*; point at one for the exact date and time. More tickets load by themselves as you scroll to the end of the list (the same on *Notifications*, *Help* and *Users*); with the keyboard, use *Load more* at the end. On a smaller screen the list never scrolls sideways: *Updated*, *Category*, *Created* and *Requester* move, one by one, into a grey line under the title, and on a phone every ticket becomes a card, with the column names above the cards as *Sort by* buttons.

**Take a ticket.** In *My teams' queue* (new tickets of a category whose team you are in), **Take it** assigns the ticket to you; the team stays on it. On a ticket page, the assignees bar under the title has *Assign to me*, and *+ Add* for somebody else or a whole group (one list with both); the × on a name removes it. *Start work* on a ticket without a person assigns you too.

**Work on a ticket.** The buttons above the conversation:

| Button | What it does |
|---|---|
| **Start work** | *New* → *In Progress* |
| **Ask requester** | → *Waiting on Requester*, with a public comment saying what you need |
| **Resume work** | *Waiting on Requester* → *In Progress* |
| **Resolve** | → *Resolved*, with a public comment describing the solution |
| **Close as…** (behind **…**) | Closes a ticket without a solution: *duplicate*, *invalid* or *cancelled* |
| **Edit ticket** | Title, description, priority, category |

**Talk to the requester or your colleagues.** A normal comment is public. Tick **Internal note — only Support and Admin can see it** for notes the requester must not see. Type `@` to mention someone (section 7). The book button inserts a link to a help article.

**Deadlines (SLA).** Every ticket has a *response due* and a *resolution due* time, from its priority (and its category, if the category has its own times). Moving a ticket to another category works its deadlines out again, counted from when it was created. The ticket page shows both (*Met*, *Missed*, *Overdue* or the time left, with a bar of the time used that turns amber in the last quarter); an **Overdue** badge marks late tickets in the lists. The first response is your first public reply.

**Groups.** On the *Groups* page you see the groups (teams), their members and queue sizes. Ask to join a group; a member or an admin accepts. Members can add colleagues directly and leave.

**Help articles.** *Help* → *Write an article*: title, category and text. An article is a draft until you tick **Published**. Tick **Internal** if only Support and Admin may read it.

**Profile.** Your statistics: active tickets, resolved and closed ones, average time to the first reply and to the solution, the average rating, and a chart of closed tickets per week. Here you also get new recovery codes and switch notification emails on or off.

## 6. Admin

An admin can do everything Support can, plus run the system. The dashboard adds **All tickets now**: the open tickets by status, priority, category and person.

**Users.** *Users* → *New user*: name, email and role. The person gets an email with a link to choose their password; you never see a password. If the email couldn't be sent, you're told, and *Reset password* sends a new link. The list shows each person's role, whether they are **online** right now (the app open in their browser) or when they were last active, and whether the account is deactivated; it refreshes itself every 30 seconds. **Click a person** to open their panel on the right, with their details and what you can do:

- **Edit** the name, email or role;
- **Reset password**: emails them a link to choose a new password; their old password stops working at once and they are logged out everywhere, their two-factor login stays (if the email can't be sent, nothing changes);
- **Reset two-factor** (lost phone, never your own): they are logged out and set it up again;
- **End all sessions** (never your own): logs them out on every device, e.g. after a lost laptop; a page they still have open stops working within 10 minutes, and they can log in again with their password;
- **Deactivate** the account instead of deleting it, so the ticket history stays complete;
- **View statistics**: their profile statistics.

Escape or the × closes the panel.

Clicking anyone's name anywhere in the app opens their profile with their statistics.

**Categories.** Create, rename, deactivate categories. Give a category a **team** (one of the groups): its new tickets are assigned to that team and appear in its queue.

**Groups.** Create, rename, activate and deactivate groups; add and remove members; accept requests to join.

**SLA.** The response and resolution targets per priority, in hours. The *default times* apply to every category without its own. Under *Categories with their own times*, *Add times for a category* gives a category its own table (it starts as a copy of the default one), for example faster times for security incidents; *Use the default times* removes it again. A change applies to tickets created afterwards, and to tickets whose priority or category changes; existing tickets keep their deadlines.

**Reports.** Choose a range (the last 7, 30 or 90 days, 12 months, or two dates). The page shows tickets created and resolved over time, totals, average times to the first reply and to resolve, SLA compliance, satisfaction ratings, and the created tickets by priority and category. **Export these tickets (CSV)** downloads the range's tickets for Excel.

**Audit log.** Who changed what in the system, and when: accounts, passwords and two-factor login, groups and their members, categories, SLA times, and deleted tickets and help articles. The newest entries come first; click *When*, *Done by* or *Action* to sort. Filter by the action, by the person who did it (name or email), or by days (counted in UTC), then *Apply filters*. Entries can't be changed or deleted. What happened on a ticket is on its own page, under *Activity*.

**Delete a ticket.** Only an admin can, with *Delete* behind the **…** button on its page. It can't be undone; usually closing is the better choice.

## 7. Writing comments

Descriptions, comments and status notes use **Markdown**, with a toolbar like on GitHub:

- **Toolbar and shortcuts:** heading, bold (Ctrl+B), italic (Ctrl+I), quote, code (Ctrl+E), link (Ctrl+K), lists. **Ctrl+Enter** sends. *Preview* shows the result before sending.
- **Files:** up to 5 per comment, 10 MB each: pictures, PDF, text, Word, Excel, PowerPoint and ZIP. Drag them onto the text box or use the paperclip. A picture is placed in the text at the cursor; click any picture to open the viewer (zoom, arrows to the ticket's other pictures). *Download all* saves a comment's files as one ZIP.
- **Mentions:** type `@` and pick a person taking part in the ticket, a group, `@all`, `@Support` or `@Admin`. They are notified.

## 8. Notifications

You're told when something happens on your tickets: a new ticket (Support), a reply, a status change, an assignment, a mention, an internal note (Support and Admin only). You're never told about your own actions.

- **The bell** shows the number of unread notifications and the newest ones. Click one to open its ticket; it is then read. *Notifications* lists all of them; *Mark all as read* clears the number.
- **Emails** say what happened and link to the ticket; they never contain the text itself. Switch them off on your *Profile* (*Email me when something happens on my tickets*); the bell stays on either way.
