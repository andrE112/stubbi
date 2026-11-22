// Profile statistics (F-22; docs/vision-and-features.md "Profile statistics").
//
// Two kinds, chosen by the account's role:
//   - staff (Support, Admin): the tickets they are on now, and the ones resolved or closed
//     while they were on them. "On them" means assigned personally or through a group. For
//     resolved and closed tickets it is who was on the ticket at that moment, which the
//     tickets service records in TicketOutcomeMember when the status changes.
//   - requester: the tickets raised for them.
//
// Everything is counted with a few plain queries and then summed up here in TypeScript,
// which keeps each number easy to follow. A help desk's few thousand tickets are no
// problem for that; Step 8's dashboards can move heavy sums into SQL if ever needed.
import { STATS_WEEKS, summarizeRatings } from '@stubbi/shared';
import type {
  CloseBreakdown,
  RequesterStats,
  Role,
  StaffStats,
  UserStats,
  WeekCount,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { ForbiddenError, NotFoundError } from '../../lib/errors.ts';
import { assignedTo } from '../tickets/tickets.service.ts';
import type { CloseReason, Prisma } from '../../generated/prisma/client.ts';

type Viewer = { userId: number; role: Role };
type StatsUser = UserStats['user'];

const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;

/** Everyone sees their own statistics; an admin sees anyone's. */
export async function getUserStats(
  viewer: Viewer,
  id: number,
  now = new Date(),
): Promise<UserStats> {
  if (viewer.userId !== id && viewer.role !== 'ADMIN') {
    throw new ForbiddenError('You can only see your own statistics.');
  }
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, fullName: true, email: true, role: true, isActive: true },
  });
  if (!user) throw new NotFoundError('User not found.');

  return user.role === 'REQUESTER' ? requesterStats(user) : staffStats(user, now);
}

// ---------------------------------------------------------------------------
// Support and Admin
// ---------------------------------------------------------------------------

async function staffStats(user: StatsUser, now: Date): Promise<StaffStats> {
  const userId = user.id;

  // The tickets they are or were on, as conditions for the database rather than lists of
  // ticket ids. A busy person was on thousands of tickets, and a query with
  // `id IN (<thousands of ids>)` is slow to send (docs/architecture.md "Performance"); a
  // condition like "has an outcome record of this person" becomes a small sub-query instead.
  //   - activeNow: open tickets they are on now, the same rule as "Assigned to me";
  //   - resolvedBy / closedBy: resolved or closed while they were on the ticket (recorded
  //     at that moment in TicketOutcomeMember).
  const activeNow: Prisma.TicketWhereInput = {
    AND: [assignedTo(userId), { status: { in: ['NEW', 'IN_PROGRESS', 'WAITING_ON_REQUESTER'] } }],
  };
  const resolvedBy: Prisma.TicketWhereInput = {
    outcomeMembers: { some: { userId, outcome: 'RESOLVED' } },
  };
  const closedBy: Prisma.TicketWhereInput = {
    outcomeMembers: { some: { userId, outcome: 'CLOSED' } },
  };

  // Questions that don't depend on each other, so they run at the same time
  // (Promise.all waits for all of them). Each is a plain query on one table; the records and
  // their tickets are matched up below by ticket id.
  const [
    active,
    resolvedRecords,
    resolvedTickets,
    closedRecords,
    closedTickets,
    written,
    reopenings,
    firstReplies,
  ] = await Promise.all([
    prisma.ticket.findMany({
      where: activeNow,
      select: { id: true, status: true, createdAt: true },
    }),
    prisma.ticketOutcomeMember.findMany({
      where: { userId, outcome: 'RESOLVED' },
      select: { ticketId: true, recordedAt: true },
    }),
    prisma.ticket.findMany({
      where: resolvedBy,
      select: { id: true, createdAt: true, rating: true },
    }),
    prisma.ticketOutcomeMember.findMany({
      where: { userId, outcome: 'CLOSED' },
      select: { recordedAt: true },
    }),
    prisma.ticket.findMany({ where: closedBy, select: { id: true, closeReason: true } }),
    // What they wrote themselves: public replies (status notes included) and internal notes.
    prisma.comment.groupBy({
      by: ['isInternal'],
      where: { authorId: userId },
      _count: { _all: true },
    }),
    // The requesters' reopenings of the tickets they resolved.
    prisma.ticketEvent.findMany({
      where: { ...REOPENED, ticket: resolvedBy },
      select: { ticketId: true, createdAt: true },
    }),
    firstReplyTimes([activeNow, resolvedBy, closedBy]),
  ]);
  const writtenCount = (isInternal: boolean) =>
    written.find((row) => row.isInternal === isInternal)?._count._all ?? 0;
  const resolvedTicketById = new Map(resolvedTickets.map((ticket) => [ticket.id, ticket]));

  // A resolved ticket counts as reopened when the requester sent it back to In progress
  // later than the moment recorded for the person. Only each ticket's latest reopening
  // matters for that, so it is looked up in a Map instead of searching the whole list.
  const lastReopening = new Map<number, Date>();
  for (const event of reopenings) {
    const last = lastReopening.get(event.ticketId);
    if (!last || event.createdAt > last) lastReopening.set(event.ticketId, event.createdAt);
  }
  const reopened = resolvedRecords.filter((record) => {
    const last = lastReopening.get(record.ticketId);
    return last !== undefined && last > record.recordedAt;
  }).length;

  return {
    kind: 'staff',
    user,
    active: {
      total: active.length,
      NEW: active.filter((ticket) => ticket.status === 'NEW').length,
      IN_PROGRESS: active.filter((ticket) => ticket.status === 'IN_PROGRESS').length,
      WAITING_ON_REQUESTER: active.filter((ticket) => ticket.status === 'WAITING_ON_REQUESTER')
        .length,
      oldestCreatedAt: oldest(active.map((ticket) => ticket.createdAt))?.toISOString() ?? null,
    },
    resolved: { total: resolvedRecords.length, reopened },
    closed: await closeBreakdown(closedTickets, {
      ticket: { AND: [closedBy, { closeReason: null }] },
    }),
    speed: {
      firstReplyHours: averageReplyHours(firstReplies),
      // The record keeps the first time a ticket was resolved, so this is creation to that.
      resolutionHours: averageHours(
        resolvedRecords.flatMap((record) => {
          const ticket = resolvedTicketById.get(record.ticketId);
          return ticket ? [record.recordedAt.getTime() - ticket.createdAt.getTime()] : [];
        }),
      ),
    },
    // Each ticket they resolved counts its rating once, also when they resolved it twice
    // (reopened, then resolved again). Before Step 10 such a ticket counted twice.
    satisfaction: summarizeRatings(
      resolvedTickets.flatMap((ticket) => (ticket.rating === null ? [] : [ticket.rating])),
    ),
    activity: {
      publicReplies: writtenCount(false),
      internalNotes: writtenCount(true),
      closedPerWeek: countPerWeek(
        closedRecords.map((record) => record.recordedAt),
        now,
      ),
    },
  };
}

/**
 * When each ticket matching ANY of these conditions got its first public reply by Support or
 * Admin, by ticket id. A reply by the requester themselves doesn't count, even when they are
 * Support (someone asking for help as a requester). Tickets nobody has replied to yet are not
 * in the result. The role is the author's role today. The reports use this too (F-17).
 *
 * The tickets are given as conditions, not as a list of ids, for the reason explained in
 * staffStats. And one query per condition instead of one with `OR`: PostgreSQL plans an OR
 * of such sub-queries badly here (over 200 ms for a busy person, ~17 ms for each one alone).
 */
export async function firstReplyTimes(
  conditions: Prisma.TicketWhereInput[],
): Promise<Map<number, { createdAt: Date; repliedAt: Date }>> {
  const [replyLists, ticketLists] = await Promise.all([
    Promise.all(
      conditions.map((where) =>
        prisma.comment.findMany({
          where: {
            ticket: where,
            isInternal: false,
            author: { role: { in: ['SUPPORT', 'ADMIN'] } },
          },
          select: { ticketId: true, authorId: true, createdAt: true },
        }),
      ),
    ),
    Promise.all(
      conditions.map((where) =>
        prisma.ticket.findMany({ where, select: { id: true, createdAt: true, requesterId: true } }),
      ),
    ),
  ]);
  const ticketById = new Map(ticketLists.flat().map((ticket) => [ticket.id, ticket]));
  // Oldest first, so the first reply seen for a ticket is its first reply. A ticket matching
  // two conditions brings its replies twice; the `has` check below skips the copies.
  const replies = replyLists.flat().sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const firstReply = new Map<number, { createdAt: Date; repliedAt: Date }>();
  for (const reply of replies) {
    // The lists are read at the same time, so a ticket changed in between may be missing.
    const ticket = ticketById.get(reply.ticketId);
    if (!ticket || reply.authorId === ticket.requesterId || firstReply.has(reply.ticketId)) {
      continue;
    }
    firstReply.set(reply.ticketId, { createdAt: ticket.createdAt, repliedAt: reply.createdAt });
  }
  return firstReply;
}

/** The average time from creation to the first reply (see firstReplyTimes), in hours. */
export function averageReplyHours(
  replies: Map<number, { createdAt: Date; repliedAt: Date }>,
): number | null {
  return averageHours(
    [...replies.values()].map((reply) => reply.repliedAt.getTime() - reply.createdAt.getTime()),
  );
}

// ---------------------------------------------------------------------------
// Requester
// ---------------------------------------------------------------------------

async function requesterStats(user: StatsUser): Promise<RequesterStats> {
  const tickets = await prisma.ticket.findMany({
    where: { requesterId: user.id },
    select: { id: true, status: true, closeReason: true },
  });
  const open = tickets.filter((ticket) => ticket.status !== 'CLOSED');
  const closed = tickets.filter((ticket) => ticket.status === 'CLOSED');
  const countOpen = (status: string) => open.filter((ticket) => ticket.status === status).length;

  // How many times they sent a resolved ticket of theirs back to Support.
  const reopened = await prisma.ticketEvent.count({
    where: { actorId: user.id, ticket: { requesterId: user.id }, ...REOPENED },
  });

  return {
    kind: 'requester',
    user,
    open: {
      total: open.length,
      NEW: countOpen('NEW'),
      IN_PROGRESS: countOpen('IN_PROGRESS'),
      WAITING_ON_REQUESTER: countOpen('WAITING_ON_REQUESTER'),
      RESOLVED: countOpen('RESOLVED'),
    },
    outcomes: {
      raised: tickets.length,
      // A requester's own tickets are few, so here their ids are the quickest condition.
      closed: await closeBreakdown(closed, {
        ticketId: {
          in: closed.filter((ticket) => ticket.closeReason === null).map((ticket) => ticket.id),
        },
      }),
      reopened,
    },
  };
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

// A status change from Resolved back to In progress: the requester reopened the ticket.
// The history keeps `from` and `to` in the event's JSON details; `path` reads a field in it.
const REOPENED: Prisma.TicketEventWhereInput = {
  type: 'STATUS_CHANGED',
  AND: [
    { details: { path: ['from'], equals: 'RESOLVED' } },
    { details: { path: ['to'], equals: 'IN_PROGRESS' } },
  ],
};

/**
 * How closed tickets ended. A ticket closed without a reason had been resolved: either the
 * requester confirmed it, or the system closed it after 7 days. The system's close is the
 * one without a person in the history (actor null). `solvedTickets` says whose history to
 * search: the tickets closed without a reason among these, by id or as a condition.
 */
async function closeBreakdown(
  tickets: { closeReason: CloseReason | null }[],
  solvedTickets: Prisma.TicketEventWhereInput,
): Promise<CloseBreakdown> {
  const solved = tickets.filter((ticket) => ticket.closeReason === null).length;
  const automatically =
    solved === 0
      ? 0
      : await prisma.ticketEvent.count({
          where: {
            ...solvedTickets,
            type: 'STATUS_CHANGED',
            actorId: null,
            details: { path: ['to'], equals: 'CLOSED' },
          },
        });
  const withReason = (reason: CloseReason) =>
    tickets.filter((ticket) => ticket.closeReason === reason).length;

  return {
    total: tickets.length,
    solvedConfirmed: solved - automatically,
    solvedAutomatically: automatically,
    duplicate: withReason('DUPLICATE'),
    invalid: withReason('INVALID'),
    cancelled: withReason('CANCELLED'),
  };
}

/** The average of these durations (milliseconds) in hours, to one decimal; null if none. */
export function averageHours(durationsMs: number[]): number | null {
  if (durationsMs.length === 0) return null;
  const average = durationsMs.reduce((sum, ms) => sum + ms, 0) / durationsMs.length;
  return Math.round((average / ONE_HOUR_MS) * 10) / 10;
}

function oldest(dates: Date[]): Date | undefined {
  return dates.reduce<Date | undefined>(
    (min, date) => (!min || date < min ? date : min),
    undefined,
  );
}

/**
 * Counts the dates per week for the last STATS_WEEKS weeks, oldest week first, including
 * empty weeks (a chart needs them). Weeks start on Monday, counted in UTC, so the result
 * doesn't depend on the server's time zone.
 */
export function countPerWeek(dates: Date[], now: Date): WeekCount[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  // getUTCDay(): Sunday 0 … Saturday 6. Days since Monday: Monday 0 … Sunday 6.
  const daysSinceMonday = (new Date(today).getUTCDay() + 6) % 7;
  const thisMonday = today - daysSinceMonday * ONE_DAY_MS;
  const firstMonday = thisMonday - (STATS_WEEKS - 1) * 7 * ONE_DAY_MS;

  const weeks = Array.from({ length: STATS_WEEKS }, (_, index) => ({
    weekStart: new Date(firstMonday + index * 7 * ONE_DAY_MS).toISOString().slice(0, 10),
    count: 0,
  }));
  for (const date of dates) {
    const index = Math.floor((date.getTime() - firstMonday) / (7 * ONE_DAY_MS));
    const week = weeks[index];
    if (week) week.count += 1;
  }
  return weeks;
}
