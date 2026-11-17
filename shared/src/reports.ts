import { z } from 'zod';
import { idSchema } from './ids.ts';
import { personSchema, ratingSummarySchema } from './tickets.ts';

// Dashboards and reports for admins (F-16, F-17; docs/vision-and-features.md "Dashboards
// and reports"):
//   GET /api/reports/overview            how things stand right now (the admin dashboard)
//   GET /api/reports/summary?from=&to=   what happened in a range of days (Reports page)
//   GET /api/reports/tickets.csv?from=&to=   the tickets created in that range, as a file
// The dashboards of requesters and Support need no endpoint of their own: they show
// ticket lists, which GET /api/tickets already provides with its permission checks.

// ---------------------------------------------------------------------------
// The overview: how things stand now
// ---------------------------------------------------------------------------

/** The statuses of a ticket somebody still has to work on ("active"), as in the profile statistics. */
export const ACTIVE_STATUSES = ['NEW', 'IN_PROGRESS', 'WAITING_ON_REQUESTER'] as const;

const countSchema = z.number().int().nonnegative();

const categoryCountSchema = z.object({
  category: z.object({ id: idSchema, name: z.string() }),
  count: countSchema,
});

export const reportOverviewSchema = z.object({
  /** Every ticket there is, by its status now. */
  byStatus: z.object({
    NEW: countSchema,
    IN_PROGRESS: countSchema,
    WAITING_ON_REQUESTER: countSchema,
    RESOLVED: countSchema,
    CLOSED: countSchema,
  }),
  /** The active tickets by priority. */
  activeByPriority: z.object({
    LOW: countSchema,
    MEDIUM: countSchema,
    HIGH: countSchema,
    URGENT: countSchema,
  }),
  /** The active tickets by category, the busiest category first; empty ones are left out. */
  activeByCategory: z.array(categoryCountSchema),
  /**
   * Active tickets per person working on them (assigned by name, or through a group),
   * the busiest first. Every active Support user is listed, also with 0; an admin only
   * when they have tickets.
   */
  workload: z.array(z.object({ user: personSchema, active: countSchema })),
  /** Active tickets nobody is assigned to: no person and no group. */
  unassigned: countSchema,
  /**
   * Active tickets that are assigned, but to nobody who can work on them: only to
   * deactivated accounts, or to a group without (active) members. With `unassigned` and
   * the tickets in `workload` these are all active tickets.
   */
  withoutActivePerson: countSchema,
  /**
   * Active tickets past an SLA deadline right now (F-18): `total` counts each ticket once,
   * `response` and `resolution` say which deadline (a ticket can be past both).
   */
  overdue: z.object({ total: countSchema, response: countSchema, resolution: countSchema }),
});
export type ReportOverview = z.infer<typeof reportOverviewSchema>;

/** How many tickets met an SLA deadline and how many missed it. */
const slaComplianceSchema = z.object({ onTime: countSchema, late: countSchema });

// ---------------------------------------------------------------------------
// The report for a range of days
// ---------------------------------------------------------------------------

/** The longest range a report covers, both days included (two years). */
export const MAX_REPORT_DAYS = 731;

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** How many days a range covers, both included. The days are calendar days in UTC. */
export function daysInRange(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / ONE_DAY_MS + 1;
}

/** `?from=2026-10-15&to=2026-11-14`: whole days in UTC, both included. */
export const reportRangeQuerySchema = z
  .object({
    from: z.iso.date('Enter the first day as YYYY-MM-DD.'),
    to: z.iso.date('Enter the last day as YYYY-MM-DD.'),
  })
  .refine((range) => range.from <= range.to, {
    path: ['to'],
    message: 'The last day must not be before the first day.',
  })
  .refine((range) => daysInRange(range.from, range.to) <= MAX_REPORT_DAYS, {
    path: ['to'],
    message: 'A report covers at most two years.',
  });
export type ReportRange = z.infer<typeof reportRangeQuerySchema>;

/** How the time line is cut into steps: by day for short ranges, by week or month for long ones. */
export const reportStepSchema = z.enum(['day', 'week', 'month']);
export type ReportStep = z.infer<typeof reportStepSchema>;

export const reportSummarySchema = z.object({
  from: z.string(),
  to: z.string(),
  step: reportStepSchema,
  totals: z.object({
    /** Tickets created in the range. */
    created: countSchema,
    /** Tickets resolved in the range (and not reopened since). */
    resolved: countSchema,
    /** Tickets closed in the range without a solution: duplicate, invalid or cancelled. */
    closedWithoutSolution: countSchema,
  }),
  /** One entry per step, oldest first, also for steps in which nothing happened. */
  series: z.array(
    z.object({
      /** The step's first day (YYYY-MM-DD): the day itself, the week's Monday, the 1st of the month. */
      start: z.string(),
      created: countSchema,
      resolved: countSchema,
    }),
  ),
  averages: z.object({
    /** Creation to the first public reply by Support or Admin, for tickets created in the range. */
    firstReplyHours: z.number().nullable(),
    /** Creation to resolution, for tickets resolved in the range. */
    resolutionHours: z.number().nullable(),
  }),
  /** The tickets created in the range, by priority and by category (busiest first). */
  createdByPriority: z.object({
    LOW: countSchema,
    MEDIUM: countSchema,
    HIGH: countSchema,
    URGENT: countSchema,
  }),
  createdByCategory: z.array(categoryCountSchema),
  /**
   * SLA compliance (F-18).
   *   - response: the tickets created in the range. On time = first response by the
   *     deadline. Late = a later first response, or none yet while the deadline has passed
   *     and the ticket is still open. Tickets closed without any response (a duplicate,
   *     say) and those whose deadline is still ahead are in neither.
   *   - resolution: the tickets resolved in the range, resolved by their deadline or after.
   */
  sla: z.object({ response: slaComplianceSchema, resolution: slaComplianceSchema }),
  /** The satisfaction ratings given in the range (F-23). */
  satisfaction: ratingSummarySchema,
});
export type ReportSummary = z.infer<typeof reportSummarySchema>;
