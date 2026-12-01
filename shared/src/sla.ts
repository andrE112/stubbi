import { z } from 'zod';
import { TICKET_PRIORITIES, ticketPrioritySchema } from './enums.ts';
import type { TicketPriority, TicketStatus } from './enums.ts';

// The simple SLA (F-18, docs/vision-and-features.md §6). Each priority has two targets:
// the time to the first response and the time to the solution. A ticket's deadlines are
// its creation time plus the targets of its priority. The clock runs on calendar time,
// 24/7, and never pauses.
//
//   GET /api/sla-targets   the four targets of the default table (admins)
//   PUT /api/sla-targets   all four at once (admins)
//
// A category can have its own table of the same shape (ADR-013); every other category uses
// the default table:
//   GET    /api/sla-targets/categories      every category with its own table (admins)
//   PUT    /api/sla-targets/categories/:id  set or replace a category's table (admins)
//   DELETE /api/sla-targets/categories/:id  the category uses the default table again

// ---------------------------------------------------------------------------
// The targets
// ---------------------------------------------------------------------------

/** The longest target an admin can set: one year, in minutes. */
export const MAX_SLA_MINUTES = 365 * 24 * 60;

const minutesSchema = z
  .number()
  .int('Enter whole minutes.')
  .min(1, 'A target must be at least 1 minute.')
  .max(MAX_SLA_MINUTES, 'A target may be at most one year.');

export const slaTargetSchema = z
  .object({
    priority: ticketPrioritySchema,
    /** Minutes from creation to the first response. */
    responseMinutes: minutesSchema,
    /** Minutes from creation to the solution. */
    resolutionMinutes: minutesSchema,
  })
  .refine((target) => target.resolutionMinutes >= target.responseMinutes, {
    path: ['resolutionMinutes'],
    message: 'The time to resolve must not be shorter than the time to the first response.',
  });
export type SlaTarget = z.infer<typeof slaTargetSchema>;

/** The answer of GET /api/sla-targets: one target per priority, Urgent first. */
export const slaTargetListSchema = z.array(slaTargetSchema);

/** PUT /api/sla-targets: the targets of all four priorities, each exactly once. */
export const updateSlaTargetsRequestSchema = z.object({
  targets: z
    .array(slaTargetSchema)
    .length(TICKET_PRIORITIES.length, 'Send a target for every priority.')
    .refine(
      (targets) => new Set(targets.map((target) => target.priority)).size === targets.length,
      'Send each priority once.',
    ),
});
export type UpdateSlaTargetsRequest = z.infer<typeof updateSlaTargetsRequestSchema>;

/** A category with its own SLA table (ADR-013), as GET /api/sla-targets/categories lists it. */
export const categorySlaSchema = z.object({
  category: z.object({ id: z.number().int().positive(), name: z.string(), isActive: z.boolean() }),
  /** One target per priority, Urgent first. */
  targets: slaTargetListSchema,
});
export type CategorySla = z.infer<typeof categorySlaSchema>;

/** The answer of GET /api/sla-targets/categories, sorted by category name. */
export const categorySlaListSchema = z.array(categorySlaSchema);

// ---------------------------------------------------------------------------
// A ticket's SLA
// ---------------------------------------------------------------------------

/**
 * A ticket's deadlines and how it stands with them, as Support and Admin see them on the
 * ticket and in lists (requesters don't get it). Times are ISO strings; null when the
 * ticket has no deadlines (only possible for tickets made before Step 9 by hand).
 */
export const ticketSlaSchema = z.object({
  responseDueAt: z.string().nullable(),
  resolutionDueAt: z.string().nullable(),
  /** The first public reply by Support or Admin; null while there is none. */
  firstRespondedAt: z.string().nullable(),
  /** Still open, no response yet, and the response deadline has passed. */
  responseOverdue: z.boolean(),
  /** Still open (not resolved or closed), and the resolution deadline has passed. */
  resolutionOverdue: z.boolean(),
});
export type TicketSla = z.infer<typeof ticketSlaSchema>;

/** The statuses in which a ticket's clock is still running: it is not resolved or closed. */
export const SLA_RUNNING_STATUSES: readonly TicketStatus[] = [
  'NEW',
  'IN_PROGRESS',
  'WAITING_ON_REQUESTER',
];

type SlaFacts = {
  status: TicketStatus;
  responseDueAt: Date | null;
  resolutionDueAt: Date | null;
  firstRespondedAt: Date | null;
};

/**
 * Is this ticket past a deadline at the moment `now`? Pure, so the API and the tests use
 * the same rule:
 *   - response: still open, nobody from Support or Admin has replied, and the deadline
 *     has passed;
 *   - resolution: still open (a resolved ticket has met or missed it already), and the
 *     deadline has passed.
 */
export function slaState(ticket: SlaFacts, now: Date): TicketSla {
  const running = SLA_RUNNING_STATUSES.includes(ticket.status);
  const passed = (due: Date | null) => due !== null && due.getTime() < now.getTime();
  return {
    responseDueAt: ticket.responseDueAt?.toISOString() ?? null,
    resolutionDueAt: ticket.resolutionDueAt?.toISOString() ?? null,
    firstRespondedAt: ticket.firstRespondedAt?.toISOString() ?? null,
    responseOverdue: running && ticket.firstRespondedAt === null && passed(ticket.responseDueAt),
    resolutionOverdue: running && passed(ticket.resolutionDueAt),
  };
}

/** A ticket's deadlines: its creation time plus the targets of its priority. */
export function dueDates(
  createdAt: Date,
  target: { responseMinutes: number; resolutionMinutes: number },
): { responseDueAt: Date; resolutionDueAt: Date } {
  const minute = 60 * 1000;
  return {
    responseDueAt: new Date(createdAt.getTime() + target.responseMinutes * minute),
    resolutionDueAt: new Date(createdAt.getTime() + target.resolutionMinutes * minute),
  };
}

/** The default targets (docs/vision-and-features.md §6), also written by the migration. */
export const DEFAULT_SLA_TARGETS: Record<
  TicketPriority,
  { responseMinutes: number; resolutionMinutes: number }
> = {
  URGENT: { responseMinutes: 60, resolutionMinutes: 8 * 60 },
  HIGH: { responseMinutes: 4 * 60, resolutionMinutes: 24 * 60 },
  MEDIUM: { responseMinutes: 8 * 60, resolutionMinutes: 3 * 24 * 60 },
  LOW: { responseMinutes: 24 * 60, resolutionMinutes: 5 * 24 * 60 },
};
