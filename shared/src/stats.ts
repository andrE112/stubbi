import { z } from 'zod';
import { roleSchema } from './enums.ts';
import { ratingSummarySchema } from './tickets.ts';

// Profile statistics (F-22): GET /api/users/:id/stats. Everyone sees their own; an admin
// sees anyone's. Support and Admin accounts get the "staff" numbers, requesters their own
// kind. Every number covers all time, except the weekly chart (the last 12 weeks).

/** Whose statistics these are: enough to head the page. */
export const statsUserSchema = z.object({
  id: z.number().int().positive(),
  fullName: z.string(),
  email: z.string(),
  role: roleSchema,
  isActive: z.boolean(),
});

/**
 * How closed tickets ended. `solvedConfirmed`: resolved, and the requester confirmed it;
 * `solvedAutomatically`: resolved, and closed by the system after 7 days without an answer.
 * The other three are the close reasons Support or Admin gave without a solution.
 */
export const closeBreakdownSchema = z.object({
  total: z.number().int(),
  solvedConfirmed: z.number().int(),
  solvedAutomatically: z.number().int(),
  duplicate: z.number().int(),
  invalid: z.number().int(),
  cancelled: z.number().int(),
});
export type CloseBreakdown = z.infer<typeof closeBreakdownSchema>;

/** Open tickets by status. */
const openByStatusSchema = z.object({
  NEW: z.number().int(),
  IN_PROGRESS: z.number().int(),
  WAITING_ON_REQUESTER: z.number().int(),
});

/** One bar of the weekly chart: the week starting on Monday `weekStart` (YYYY-MM-DD). */
export const weekCountSchema = z.object({
  weekStart: z.string(),
  count: z.number().int(),
});
export type WeekCount = z.infer<typeof weekCountSchema>;

/**
 * A Support or Admin account's numbers. "Their tickets" are the ones they are assigned
 * to, personally or through a group. For resolved and closed tickets it is who was on the
 * ticket at that moment (recorded then), whoever pressed the button.
 */
export const staffStatsSchema = z.object({
  kind: z.literal('staff'),
  user: statsUserSchema,
  /** Tickets they are on now that are not resolved or closed yet. */
  active: openByStatusSchema.extend({
    total: z.number().int(),
    /** When the oldest of them was created (ISO date), or null when there are none. */
    oldestCreatedAt: z.string().nullable(),
  }),
  /** Tickets that were resolved while they were on them, and how many came back. */
  resolved: z.object({
    total: z.number().int(),
    reopened: z.number().int(),
  }),
  closed: closeBreakdownSchema,
  /** Averages over their tickets, in hours; null when there is nothing to average yet. */
  speed: z.object({
    /** From creation to the first public reply by Support or Admin. */
    firstReplyHours: z.number().nullable(),
    /** From creation to being resolved (the first time). */
    resolutionHours: z.number().nullable(),
  }),
  /**
   * The requesters' ratings of the tickets resolved while they were on them (F-23).
   * Everyone who was on a ticket shares its rating.
   */
  satisfaction: ratingSummarySchema,
  /** What they wrote themselves, and their tickets closed per week (12 weeks, oldest first). */
  activity: z.object({
    publicReplies: z.number().int(),
    internalNotes: z.number().int(),
    closedPerWeek: z.array(weekCountSchema),
  }),
});
export type StaffStats = z.infer<typeof staffStatsSchema>;

/** A requester's numbers, about the tickets raised for them. */
export const requesterStatsSchema = z.object({
  kind: z.literal('requester'),
  user: statsUserSchema,
  /** Their tickets that are not closed yet. `WAITING_ON_REQUESTER` is waiting for them. */
  open: openByStatusSchema.extend({
    RESOLVED: z.number().int(),
    total: z.number().int(),
  }),
  outcomes: z.object({
    /** Every ticket raised for them, open or closed. */
    raised: z.number().int(),
    closed: closeBreakdownSchema,
    /** How many times they reopened a resolved ticket. */
    reopened: z.number().int(),
  }),
});
export type RequesterStats = z.infer<typeof requesterStatsSchema>;

/** Which of the two comes back depends on the account's role. */
export const userStatsSchema = z.discriminatedUnion('kind', [
  staffStatsSchema,
  requesterStatsSchema,
]);
export type UserStats = z.infer<typeof userStatsSchema>;

/** How many weeks the weekly chart shows. */
export const STATS_WEEKS = 12;
