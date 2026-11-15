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

  // Four queries that don't depend on each other, so they run at the same time
  // (Promise.all waits for all of them):
  const [active, resolved, closed, written] = await Promise.all([
    // Open tickets they are on now: the same rule as "Assigned to me" in the ticket list.
    prisma.ticket.findMany({
      where: {
        AND: [
          assignedTo(userId),
          { status: { in: ['NEW', 'IN_PROGRESS', 'WAITING_ON_REQUESTER'] } },
        ],
      },
      select: { id: true, status: true, createdAt: true },
    }),
    // Resolved and closed while they were on the ticket (recorded at that moment).
    prisma.ticketOutcomeMember.findMany({
      where: { userId, outcome: 'RESOLVED' },
      select: {
        ticketId: true,
        recordedAt: true,
        ticket: { select: { createdAt: true, rating: true } },
      },
    }),
    prisma.ticketOutcomeMember.findMany({
      where: { userId, outcome: 'CLOSED' },
      select: { recordedAt: true, ticket: { select: { id: true, closeReason: true } } },
    }),
    // What they wrote themselves: public replies (status notes included) and internal notes.
    prisma.comment.groupBy({
      by: ['isInternal'],
      where: { authorId: userId },
      _count: { _all: true },
    }),
  ]);
  const writtenCount = (isInternal: boolean) =>
    written.find((row) => row.isInternal === isInternal)?._count._all ?? 0;

  // Every ticket they are or were on, for the first-reply average.
  const theirTicketIds = new Set([
    ...active.map((ticket) => ticket.id),
    ...resolved.map((row) => row.ticketId),
    ...closed.map((row) => row.ticket.id),
  ]);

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
    resolved: {
      total: resolved.length,
      reopened: await countReopenedAfter(resolved),
    },
    closed: await closeBreakdown(closed.map((row) => row.ticket)),
    speed: {
      firstReplyHours: await averageFirstReplyHours([...theirTicketIds]),
      // The record keeps the first time a ticket was resolved, so this is creation to that.
      resolutionHours: averageHours(
        resolved.map((row) => row.recordedAt.getTime() - row.ticket.createdAt.getTime()),
      ),
    },
    satisfaction: summarizeRatings(
      resolved.flatMap((row) => (row.ticket.rating === null ? [] : [row.ticket.rating])),
    ),
    activity: {
      publicReplies: writtenCount(false),
      internalNotes: writtenCount(true),
      closedPerWeek: countPerWeek(
        closed.map((row) => row.recordedAt),
        now,
      ),
    },
  };
}

/**
 * How many of these resolved tickets the requester reopened afterwards: a status change
 * from Resolved back to In progress later than the moment recorded for the person.
 */
async function countReopenedAfter(
  resolved: { ticketId: number; recordedAt: Date }[],
): Promise<number> {
  if (resolved.length === 0) return 0;
  const reopenings = await prisma.ticketEvent.findMany({
    where: { ticketId: { in: resolved.map((row) => row.ticketId) }, ...REOPENED },
    select: { ticketId: true, createdAt: true },
  });
  return resolved.filter((row) =>
    reopenings.some((event) => event.ticketId === row.ticketId && event.createdAt > row.recordedAt),
  ).length;
}

/**
 * When each of these tickets got its first public reply by Support or Admin, by ticket id.
 * A reply by the requester themselves doesn't count, even when they are Support (someone
 * asking for help as a requester). Tickets nobody has replied to yet are not in the
 * result. The role is the author's role today. The reports use this too (F-17).
 */
export async function firstReplyTimes(
  ticketIds: number[],
): Promise<Map<number, { createdAt: Date; repliedAt: Date }>> {
  const firstReply = new Map<number, { createdAt: Date; repliedAt: Date }>();
  if (ticketIds.length === 0) return firstReply;

  const replies = await prisma.comment.findMany({
    where: {
      ticketId: { in: ticketIds },
      isInternal: false,
      author: { role: { in: ['SUPPORT', 'ADMIN'] } },
    },
    orderBy: { createdAt: 'asc' },
    select: {
      ticketId: true,
      authorId: true,
      createdAt: true,
      ticket: { select: { createdAt: true, requesterId: true } },
    },
  });

  // Oldest first, so the first reply seen for a ticket is its first reply.
  for (const reply of replies) {
    if (reply.authorId === reply.ticket.requesterId || firstReply.has(reply.ticketId)) continue;
    firstReply.set(reply.ticketId, {
      createdAt: reply.ticket.createdAt,
      repliedAt: reply.createdAt,
    });
  }
  return firstReply;
}

/**
 * The average time from a ticket's creation to its first reply (see firstReplyTimes), over
 * these tickets, in hours. Null when none of them has been replied to.
 */
export async function averageFirstReplyHours(ticketIds: number[]): Promise<number | null> {
  const replies = await firstReplyTimes(ticketIds);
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
      closed: await closeBreakdown(tickets.filter((ticket) => ticket.status === 'CLOSED')),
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
 * one without a person in the history (actor null).
 */
async function closeBreakdown(
  tickets: { id: number; closeReason: CloseReason | null }[],
): Promise<CloseBreakdown> {
  const solvedIds = tickets.filter((ticket) => ticket.closeReason === null).map((t) => t.id);
  const automatically =
    solvedIds.length === 0
      ? 0
      : await prisma.ticketEvent.count({
          where: {
            ticketId: { in: solvedIds },
            type: 'STATUS_CHANGED',
            actorId: null,
            details: { path: ['to'], equals: 'CLOSED' },
          },
        });
  const withReason = (reason: CloseReason) =>
    tickets.filter((ticket) => ticket.closeReason === reason).length;

  return {
    total: tickets.length,
    solvedConfirmed: solvedIds.length - automatically,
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
