// Figures for the admin dashboard and the Reports page, and the CSV export (F-16, F-17;
// docs/vision-and-features.md "Dashboards and reports"). Only admins reach this code; the
// routes check that. Everything here only reads.
//
// Counting is left to the database where it can do it in one go (`groupBy` and `count`
// are "aggregate queries": the database returns the sums, not the rows). Where the rows
// are needed anyway, e.g. to sort them into days and weeks, only the few columns used are
// loaded and the rest happens here in TypeScript, which keeps each number easy to follow.
import {
  ACTIVE_STATUSES,
  CLOSE_REASON_LABELS,
  PRIORITY_LABELS,
  SLA_RUNNING_STATUSES,
  STATUS_LABELS,
  daysInRange,
  summarizeRatings,
} from '@stubbi/shared';
import type {
  ReportOverview,
  ReportRange,
  ReportStep,
  ReportSummary,
  TicketPriority,
  TicketStatus,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { toCsv } from '../../lib/csv.ts';
import { averageHours, averageReplyHours, firstReplyTimes } from '../stats/stats.service.ts';
import type { Prisma } from '../../generated/prisma/client.ts';
import { overdueWhere } from '../sla/sla.service.ts';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const activeTickets: Prisma.TicketWhereInput = { status: { in: [...ACTIVE_STATUSES] } };

// ---------------------------------------------------------------------------
// The overview: how things stand now
// ---------------------------------------------------------------------------

export async function getOverview(now = new Date()): Promise<ReportOverview> {
  // The questions don't depend on each other, so they are asked at the same time.
  const overdue = overdueWhere(now);
  const [
    statusRows,
    priorityRows,
    categoryRows,
    unassigned,
    assigned,
    staff,
    overdueTotal,
    overdueResponse,
    overdueResolution,
  ] = await Promise.all([
    prisma.ticket.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.ticket.groupBy({ by: ['priority'], where: activeTickets, _count: { _all: true } }),
    prisma.ticket.groupBy({ by: ['categoryId'], where: activeTickets, _count: { _all: true } }),
    prisma.ticket.count({
      where: { ...activeTickets, assignees: { none: {} }, groups: { none: {} } },
    }),
    // Who works on each active ticket that is assigned at all: by name, and through the
    // groups' current members.
    prisma.ticket.findMany({
      where: { ...activeTickets, OR: [{ assignees: { some: {} } }, { groups: { some: {} } }] },
      select: {
        assignees: { select: { userId: true } },
        groups: { select: { group: { select: { members: { select: { userId: true } } } } } },
      },
    }),
    prisma.user.findMany({
      where: { isActive: true, role: { in: ['SUPPORT', 'ADMIN'] } },
      select: { id: true, fullName: true, role: true },
    }),
    // Past an SLA deadline: any of them, and each kind on its own.
    prisma.ticket.count({ where: overdue }),
    prisma.ticket.count({
      where: { status: overdue.status, firstRespondedAt: null, responseDueAt: { lt: now } },
    }),
    prisma.ticket.count({ where: { status: overdue.status, resolutionDueAt: { lt: now } } }),
  ]);

  const byStatus = { NEW: 0, IN_PROGRESS: 0, WAITING_ON_REQUESTER: 0, RESOLVED: 0, CLOSED: 0 };
  for (const row of statusRows) byStatus[row.status] = row._count._all;

  const activeByPriority = { LOW: 0, MEDIUM: 0, HIGH: 0, URGENT: 0 };
  for (const row of priorityRows) activeByPriority[row.priority] = row._count._all;

  // How many active tickets each person is on. A Set per ticket counts someone once who
  // is assigned by name and is also in one of the ticket's groups.
  const staffIds = new Set(staff.map((user) => user.id));
  const activePerUser = new Map<number, number>();
  // Assigned, but to nobody who can work on it: everyone on it has been deactivated, or
  // its group has no members. Those would otherwise show up nowhere.
  let withoutActivePerson = 0;
  for (const ticket of assigned) {
    const userIds = new Set([
      ...ticket.assignees.map((row) => row.userId),
      ...ticket.groups.flatMap((row) => row.group.members.map((member) => member.userId)),
    ]);
    for (const userId of userIds) activePerUser.set(userId, (activePerUser.get(userId) ?? 0) + 1);
    if (![...userIds].some((userId) => staffIds.has(userId))) withoutActivePerson += 1;
  }
  const workload = staff
    .map((user) => ({
      user: { id: user.id, fullName: user.fullName },
      role: user.role,
      active: activePerUser.get(user.id) ?? 0,
    }))
    // Working on tickets is Support's job, so they are all listed; an admin only shows
    // up when they have tickets.
    .filter((row) => row.role === 'SUPPORT' || row.active > 0)
    .sort((a, b) => b.active - a.active || a.user.fullName.localeCompare(b.user.fullName))
    .map(({ user, active }) => ({ user, active }));

  return {
    byStatus,
    activeByPriority,
    activeByCategory: await withCategoryNames(categoryRows),
    workload,
    unassigned,
    withoutActivePerson,
    overdue: { total: overdueTotal, response: overdueResponse, resolution: overdueResolution },
  };
}

/** Turns "category id → count" rows into named entries, the busiest category first. */
async function withCategoryNames(
  rows: { categoryId: number; _count: { _all: number } }[],
): Promise<ReportOverview['activeByCategory']> {
  const categories = await prisma.category.findMany({
    where: { id: { in: rows.map((row) => row.categoryId) } },
    select: { id: true, name: true },
  });
  return categories
    .map((category) => ({
      category,
      count: rows.find((row) => row.categoryId === category.id)!._count._all,
    }))
    .sort((a, b) => b.count - a.count || a.category.name.localeCompare(b.category.name));
}

// ---------------------------------------------------------------------------
// The report for a range of days
// ---------------------------------------------------------------------------

/**
 * A range of whole days as two moments: from the start of the first day up to (not
 * including) the start of the day after the last one. Days are counted in UTC, like the
 * ticket list's "created from / to" filter.
 */
function rangeMoments(range: ReportRange): { gte: Date; lt: Date } {
  const start = Date.parse(`${range.from}T00:00:00.000Z`);
  const end = Date.parse(`${range.to}T00:00:00.000Z`) + ONE_DAY_MS;
  return { gte: new Date(start), lt: new Date(end) };
}

/** The time line's steps: days up to a month, weeks up to half a year, months beyond. */
export function stepFor(days: number): ReportStep {
  if (days <= 31) return 'day';
  if (days <= 183) return 'week';
  return 'month';
}

/** The first day (YYYY-MM-DD, UTC) of the step this moment falls into. */
export function stepStart(moment: Date, step: ReportStep): string {
  const year = moment.getUTCFullYear();
  const month = moment.getUTCMonth();
  const day = moment.getUTCDate();
  let start = Date.UTC(year, month, day);
  if (step === 'week') {
    // getUTCDay(): Sunday 0 … Saturday 6. Days since Monday: Monday 0 … Sunday 6.
    const daysSinceMonday = (new Date(start).getUTCDay() + 6) % 7;
    start -= daysSinceMonday * ONE_DAY_MS;
  }
  if (step === 'month') start = Date.UTC(year, month, 1);
  return new Date(start).toISOString().slice(0, 10);
}

/**
 * The time line: one entry per step from the range's first to its last day, oldest first,
 * with how many of the given moments fall into each. Steps with nothing in them are kept
 * (a chart needs them).
 */
export function buildSeries(
  range: ReportRange,
  step: ReportStep,
  created: Date[],
  resolved: Date[],
): ReportSummary['series'] {
  const series = new Map<string, { start: string; created: number; resolved: number }>();
  const last = Date.parse(`${range.to}T00:00:00.000Z`);
  // Walking through the range day by day visits every step at least once.
  for (let day = Date.parse(`${range.from}T00:00:00.000Z`); day <= last; day += ONE_DAY_MS) {
    const start = stepStart(new Date(day), step);
    if (!series.has(start)) series.set(start, { start, created: 0, resolved: 0 });
  }
  for (const moment of created) series.get(stepStart(moment, step))!.created += 1;
  for (const moment of resolved) series.get(stepStart(moment, step))!.resolved += 1;
  return [...series.values()];
}

export async function getSummary(range: ReportRange, now = new Date()): Promise<ReportSummary> {
  const moments = rangeMoments(range);

  const [created, resolved, closedWithoutSolution, rated, firstReplies] = await Promise.all([
    prisma.ticket.findMany({
      where: { createdAt: moments },
      select: {
        id: true,
        createdAt: true,
        priority: true,
        categoryId: true,
        status: true,
        responseDueAt: true,
        firstRespondedAt: true,
      },
    }),
    // `resolvedAt` is emptied when a ticket is reopened, so these are the tickets whose
    // solution still stands.
    prisma.ticket.findMany({
      where: { resolvedAt: moments },
      select: { createdAt: true, resolvedAt: true, resolutionDueAt: true },
    }),
    prisma.ticket.count({ where: { closedAt: moments, closeReason: { not: null } } }),
    // The ratings given in the range, whenever the ticket was created.
    prisma.ticket.findMany({
      where: { ratedAt: moments, rating: { not: null } },
      select: { rating: true },
    }),
    // When the tickets created in the range got their first reply. They are given by the
    // same condition as above, not as a list of their ids: a year holds thousands of tickets,
    // and a query with thousands of ids is slow to send (docs/architecture.md "Performance").
    firstReplyTimes([{ createdAt: moments }]),
  ]);

  const createdByPriority = { LOW: 0, MEDIUM: 0, HIGH: 0, URGENT: 0 };
  const perCategory = new Map<number, number>();
  for (const ticket of created) {
    createdByPriority[ticket.priority] += 1;
    perCategory.set(ticket.categoryId, (perCategory.get(ticket.categoryId) ?? 0) + 1);
  }

  const step = stepFor(daysInRange(range.from, range.to));

  return {
    from: range.from,
    to: range.to,
    step,
    totals: { created: created.length, resolved: resolved.length, closedWithoutSolution },
    series: buildSeries(
      range,
      step,
      created.map((ticket) => ticket.createdAt),
      resolved.map((ticket) => ticket.resolvedAt!),
    ),
    averages: {
      // The same rule as the profile statistics, from the same function.
      firstReplyHours: averageReplyHours(firstReplies),
      resolutionHours: averageHours(
        resolved.map((ticket) => ticket.resolvedAt!.getTime() - ticket.createdAt.getTime()),
      ),
    },
    createdByPriority,
    createdByCategory: await withCategoryNames(
      [...perCategory].map(([categoryId, count]) => ({ categoryId, _count: { _all: count } })),
    ),
    sla: { response: responseCompliance(created, now), resolution: resolutionCompliance(resolved) },
    satisfaction: summarizeRatings(rated.map((ticket) => ticket.rating!)),
  };
}

type Compliance = ReportSummary['sla']['response'];

/** See `sla` in shared/src/reports.ts: who got their first response in time. */
export function responseCompliance(
  tickets: {
    status: TicketStatus;
    responseDueAt: Date | null;
    firstRespondedAt: Date | null;
  }[],
  now: Date,
): Compliance {
  const result = { onTime: 0, late: 0 };
  for (const ticket of tickets) {
    // Made without deadlines (only by hand, before Step 9): nothing to measure.
    if (!ticket.responseDueAt) continue;
    if (ticket.firstRespondedAt) {
      if (ticket.firstRespondedAt <= ticket.responseDueAt) result.onTime += 1;
      else result.late += 1;
    } else if (
      SLA_RUNNING_STATUSES.includes(ticket.status) &&
      ticket.responseDueAt.getTime() < now.getTime()
    ) {
      result.late += 1;
    }
  }
  return result;
}

/** See `sla` in shared/src/reports.ts: which resolved tickets were resolved in time. */
export function resolutionCompliance(
  tickets: { resolvedAt: Date | null; resolutionDueAt: Date | null }[],
): Compliance {
  const result = { onTime: 0, late: 0 };
  for (const ticket of tickets) {
    if (!ticket.resolvedAt || !ticket.resolutionDueAt) continue;
    if (ticket.resolvedAt <= ticket.resolutionDueAt) result.onTime += 1;
    else result.late += 1;
  }
  return result;
}

// ---------------------------------------------------------------------------
// The CSV export
// ---------------------------------------------------------------------------

const CSV_HEADER = [
  'Number',
  'Title',
  'Status',
  'Priority',
  'Category',
  'Requester',
  'Assignees',
  'Groups',
  'Created (UTC)',
  'First reply (UTC)',
  'Resolved (UTC)',
  'Closed (UTC)',
  'Close reason',
  'Response due (UTC)',
  'Resolution due (UTC)',
  'Rating (1-5)',
  'Rating comment',
];

/** "2026-11-14 09:30": a moment as spreadsheets read it, in UTC. Empty when there is none. */
function csvMoment(moment: Date | null | undefined): string {
  return moment ? moment.toISOString().slice(0, 16).replace('T', ' ') : '';
}

/**
 * The tickets created in the range as a CSV file, one row per ticket, oldest first. The
 * cells are made safe by lib/csv.ts, since titles and names are what users typed.
 */
export async function exportTickets(
  range: ReportRange,
): Promise<{ fileName: string; csv: string }> {
  const inRange: Prisma.TicketWhereInput = { createdAt: rangeMoments(range) };
  // The tickets, their people, their groups and their first replies are four separate
  // queries that all use the same condition. Loading the people and groups inside the ticket
  // query (`assignees: { select: … }`) would make Prisma send every ticket id of the range
  // along, thousands of them, which is slow (docs/architecture.md "Performance").
  const [tickets, people, groups, replies] = await Promise.all([
    prisma.ticket.findMany({
      where: inRange,
      orderBy: { id: 'asc' },
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        closeReason: true,
        createdAt: true,
        resolvedAt: true,
        closedAt: true,
        responseDueAt: true,
        resolutionDueAt: true,
        rating: true,
        ratingComment: true,
        category: { select: { name: true } },
        requester: { select: { fullName: true } },
      },
    }),
    prisma.ticketAssignee.findMany({
      where: { ticket: inRange },
      orderBy: [{ assignedAt: 'asc' }, { userId: 'asc' }],
      select: { ticketId: true, user: { select: { fullName: true } } },
    }),
    prisma.ticketGroup.findMany({
      where: { ticket: inRange },
      orderBy: [{ assignedAt: 'asc' }, { groupId: 'asc' }],
      select: { ticketId: true, group: { select: { name: true } } },
    }),
    firstReplyTimes([inRange]),
  ]);
  const namesOf = (rows: { ticketId: number; name: string }[]) => {
    // The names per ticket, in the order of the rows (already sorted by the query).
    const names = new Map<number, string[]>();
    for (const row of rows) {
      const list = names.get(row.ticketId) ?? [];
      list.push(row.name);
      names.set(row.ticketId, list);
    }
    return names;
  };
  const peopleOf = namesOf(
    people.map((row) => ({ ticketId: row.ticketId, name: row.user.fullName })),
  );
  const groupsOf = namesOf(groups.map((row) => ({ ticketId: row.ticketId, name: row.group.name })));

  const rows = tickets.map((ticket) => [
    ticket.id,
    ticket.title,
    STATUS_LABELS[ticket.status as TicketStatus],
    PRIORITY_LABELS[ticket.priority as TicketPriority],
    ticket.category.name,
    ticket.requester.fullName,
    (peopleOf.get(ticket.id) ?? []).join('; '),
    (groupsOf.get(ticket.id) ?? []).join('; '),
    csvMoment(ticket.createdAt),
    csvMoment(replies.get(ticket.id)?.repliedAt),
    csvMoment(ticket.resolvedAt),
    csvMoment(ticket.closedAt),
    ticket.closeReason ? CLOSE_REASON_LABELS[ticket.closeReason] : '',
    csvMoment(ticket.responseDueAt),
    csvMoment(ticket.resolutionDueAt),
    ticket.rating ?? '',
    ticket.ratingComment ?? '',
  ]);

  return {
    fileName: `stubbi-tickets-${range.from}-to-${range.to}.csv`,
    csv: toCsv(CSV_HEADER, rows),
  };
}
