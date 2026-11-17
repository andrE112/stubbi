// The SLA targets and the "overdue" rule (F-18, docs/vision-and-features.md §6).
//
// A ticket's deadlines are written when it is created and when its priority changes
// (tickets.service.ts asks targetFor() here). Editing the targets changes only what later
// tickets get: existing tickets keep their deadlines, so past figures never change.
import { DEFAULT_SLA_TARGETS, SLA_RUNNING_STATUSES, TICKET_PRIORITIES } from '@stubbi/shared';
import type { SlaTarget, TicketPriority, UpdateSlaTargetsRequest } from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { recordAudit } from '../../lib/audit.ts';
import type { Prisma } from '../../generated/prisma/client.ts';

/** The targets, Urgent first (the order the admin page shows them in). */
export async function listTargets(): Promise<SlaTarget[]> {
  const rows = await prisma.slaTarget.findMany();
  return [...TICKET_PRIORITIES].reverse().map((priority) => {
    const row = rows.find((candidate) => candidate.priority === priority);
    // The migration writes all four, so a missing one is only possible if someone deleted
    // it by hand; the defaults stand in.
    return { priority, ...(row ?? DEFAULT_SLA_TARGETS[priority]) };
  });
}

/**
 * The target of one priority, read inside the caller's transaction (`db`), so a ticket
 * and its deadlines are saved together.
 */
export async function targetFor(
  db: Prisma.TransactionClient,
  priority: TicketPriority,
): Promise<{ responseMinutes: number; resolutionMinutes: number }> {
  const row = await db.slaTarget.findUnique({ where: { priority } });
  return row ?? DEFAULT_SLA_TARGETS[priority];
}

/** Saves all four targets at once, and notes the change in the audit log. */
export async function updateTargets(
  actorId: number,
  input: UpdateSlaTargetsRequest,
): Promise<SlaTarget[]> {
  const before = await listTargets();

  // `upsert` = update the row, or create it if it is missing. One transaction: all four
  // are saved, or none.
  await prisma.$transaction(
    input.targets.map(({ priority, responseMinutes, resolutionMinutes }) =>
      prisma.slaTarget.upsert({
        where: { priority },
        update: { responseMinutes, resolutionMinutes },
        create: { priority, responseMinutes, resolutionMinutes },
      }),
    ),
  );

  const after = await listTargets();
  await recordAudit({
    actorId,
    action: 'SLA_TARGETS_UPDATED',
    entityType: 'SlaTarget',
    // The targets are one setting for the whole system, not a numbered row.
    entityId: 0,
    details: { before, after },
  });
  return after;
}

/**
 * The tickets past a deadline at the moment `now`, as a database condition. The same rule
 * as slaState() in shared/src/sla.ts: still open, and either nobody from Support or Admin
 * has replied and the response deadline has passed, or the resolution deadline has passed.
 */
export function overdueWhere(now: Date): Prisma.TicketWhereInput {
  return {
    status: { in: [...SLA_RUNNING_STATUSES] },
    OR: [{ firstRespondedAt: null, responseDueAt: { lt: now } }, { resolutionDueAt: { lt: now } }],
  };
}
