# ADR-013: SLA targets per category

- **Status:** Accepted
- **Proposed on:** 2026-12-01
- **Decided on:** 2026-12-01 (accepted by the author)

## Context

Today there is **one SLA table**: for each of the four priorities a time for the first response and a time for the resolution (F-18, [docs/vision-and-features.md §6](../vision-and-features.md#6-sla-simple-version)). Every ticket gets its deadlines from that table, whatever it is about.

In practice different kinds of requests need different times. A security incident must be answered within minutes, whatever priority someone picked. A person locked out of their account can't work, so the first answer should come quickly. Broken hardware often waits for spare parts, so a resolution in one day is unrealistic, even when the first answer is fast.

The author wants (2026-12-01) to set **different SLA times for different categories**, with examples in the demo. The open points were decided on 2026-12-01:

- A category can have **its own full table** (all four priorities); a category without one uses the default table. Not single overridden cells, and the priority keeps mattering.
- **Changing a ticket's category recalculates its deadlines**, with the same rule as a priority change.
- Admins edit the per-category tables **on the SLA page**.

## Decision

**The default table stays; a category can switch on its own table of the same shape.**

```mermaid
flowchart TD
    t["New ticket, or its priority or category changes"] --> q{"Does the ticket's category<br/>have its own SLA table?"}
    q -->|yes| own["Its row for the ticket's priority"]
    q -->|no| def["The default table's row for the priority"]
    own --> due["Response due = creation + response time<br/>Resolution due = creation + resolution time"]
    def --> due
```

- **Data:** a new table `CategorySlaTarget` with one row per category and priority (`categoryId`, `priority`, `responseMinutes`, `resolutionMinutes`; the pair `categoryId` + `priority` is the key). A category has its own table when it has these four rows, and none otherwise; the existing `SlaTarget` table remains the default. Categories are never deleted (only deactivated), so the rows stay with them.
- **Which times apply:** `targetFor()` in `sla.service.ts` takes the category as well: its own row if it has one, otherwise the default row. It is the only place that decides, so ticket creation, priority changes and category changes all follow the same rule.
- **Category change:** like a priority change today, the deadlines are calculated again, **counted from the ticket's creation**, and a deadline that was already met stays as it was. If priority and category change in the same edit, they are calculated once with both.
- **Editing times** (default or a category's) changes only what later tickets get, and tickets whose priority or category changes afterwards. Existing tickets keep their deadlines, so past figures never change, as today.
- **SLA page (admins):** first the default table ("for all categories without their own times"), then one table per category that has its own. *Add times for a category* picks a category and starts from a copy of the default table; *Use the default times* removes a category's own table again. A deactivated category's table is shown but marked as such. The *Categories* page shows a small *Own SLA* note on categories that have one.
- **API:** the existing `GET`/`PUT /api/sla-targets` stay for the default table. New, admins only: `GET /api/sla-targets/categories` (every category with its own table), `PUT /api/sla-targets/categories/:id` (set or replace a category's four rows), `DELETE /api/sla-targets/categories/:id` (back to the default). Validated with the same rules as the default table (whole minutes from 1 minute to one year, the resolution time not shorter than the response time; the page offers quarter hours).
- **Audit log:** each change is written to it, as for the default table (`SLA_TARGETS_UPDATED`, with the category in the details; removing a table is a change too).
- **Unchanged:** requesters still never see deadlines; *overdue*, the badges, the filter and the reports work on the deadlines stored on each ticket, so they need no change. Calendar time, 24/7, no pause.
- **Demo data:** three categories get their own times, the rest use the default:

  | Category | Idea | Urgent | High | Medium | Low |
  |---|---|---|---|---|---|
  | *Default* | | 1 h / 8 h | 4 h / 1 day | 8 h / 3 days | 1 day / 5 days |
  | Security | Incidents are answered and handled fast | 15 min / 4 h | 1 h / 8 h | 4 h / 1 day | 8 h / 3 days |
  | Account & access | Someone locked out can't work: a quick first answer | 30 min / 8 h | 1 h / 1 day | 2 h / 3 days | 4 h / 5 days |
  | Hardware | Spare parts take time: longer to resolve | 1 h / 1 day | 4 h / 3 days | 8 h / 5 days | 1 day / 10 days |

  (first response / resolution). The demo tickets' deadlines are worked out with these times, so their *Met*, *Missed* and *Overdue* states match.

## Consequences

- ✅ Admins can set realistic times for different kinds of work, and the reports measure against those times.
- ✅ The priority still matters inside every category; the default table covers every category without its own, so nothing has to be filled in for each one.
- ✅ Small change: one new table, one function decides, deadlines stay stored on the ticket, the reports need no change.
- ❌ Which times a ticket got is no longer visible from its priority alone; the SLA page shows both, and the ticket page shows the deadlines themselves.
- ❌ More to set up and check: an admin can now create many tables. Only categories that need different times should get one.
- ❌ A category change can make a ticket overdue at once (e.g. moved to *Security* after a day), like a priority change can today. This is intended: the new category's promise counts from when the request came in.

## Alternatives considered

| Alternative | Why it was not chosen |
|---|---|
| Override only single priorities of a category | More flexible, but it is harder to see which time applies; the author chose whole tables |
| One pair of times per category, without priority | Simpler table, but it drops the priority rule the app and the thesis describe |
| Keep the deadlines when the category changes | A ticket filed in the wrong category would keep the wrong promise; the author chose to recalculate |
| Edit the times in each category's dialog | The times would be spread over many dialogs; on the SLA page all tables can be compared at a glance (the author's choice) |
| Store the times as columns on `Category` | Eight columns on every category, also on the many without own times; a separate table matches the existing `SlaTarget` |
