// The SLA targets and the "overdue" rule (F-18, docs/vision-and-features.md §6).
//
// There is a default table (SlaTarget), and a category can have its own table of the same
// shape (CategorySlaTarget, ADR-013). A ticket's deadlines are written when it is created
// and when its priority or category changes (tickets.service.ts asks targetFor() here).
// Editing the targets changes only what later tickets get: existing tickets keep their
// deadlines, so past figures never change.
import { DEFAULT_SLA_TARGETS, SLA_RUNNING_STATUSES, TICKET_PRIORITIES } from '@stubbi/shared';
import type {
  CategorySla,
  SlaTarget,
  TicketPriority,
  UpdateSlaTargetsRequest,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { recordAudit } from '../../lib/audit.ts';
import { NotFoundError } from '../../lib/errors.ts';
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
 * The times a ticket of this priority and category gets (ADR-013): the category's own row
 * if it has its own table, otherwise the default table's row. This is the only place that
 * decides. Read inside the caller's transaction (`db`), so a ticket and its deadlines are
 * saved together.
 */
export async function targetFor(
  db: Prisma.TransactionClient,
  priority: TicketPriority,
  categoryId: number,
): Promise<{ responseMinutes: number; resolutionMinutes: number }> {
  // `categoryId_priority` is the name Prisma gives the two-column key of CategorySlaTarget.
  const own = await db.categorySlaTarget.findUnique({
    where: { categoryId_priority: { categoryId, priority } },
  });
  if (own) return own;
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

// ---------------------------------------------------------------------------
// A category's own table (ADR-013)
// ---------------------------------------------------------------------------

/** Puts rows of one table into the order the pages show them: Urgent first. */
function urgentFirst(rows: SlaTarget[]): SlaTarget[] {
  return [...TICKET_PRIORITIES].reverse().map((priority) => {
    const { responseMinutes, resolutionMinutes } = rows.find((row) => row.priority === priority)!;
    return { priority, responseMinutes, resolutionMinutes };
  });
}

/** Every category that has its own table, sorted by name. */
export async function listCategoryTargets(): Promise<CategorySla[]> {
  const categories = await prisma.category.findMany({
    // `some` = categories with at least one row; they always have all four.
    where: { slaTargets: { some: {} } },
    select: { id: true, name: true, isActive: true, slaTargets: true },
    orderBy: { name: 'asc' },
  });
  return categories.map(({ slaTargets, ...category }) => ({
    category,
    targets: urgentFirst(slaTargets),
  }));
}

/** One category's own table, or null when it uses the default table. */
async function categoryTargets(categoryId: number): Promise<SlaTarget[] | null> {
  const rows = await prisma.categorySlaTarget.findMany({ where: { categoryId } });
  return rows.length > 0 ? urgentFirst(rows) : null;
}

async function findCategory(categoryId: number) {
  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { id: true, name: true, isActive: true },
  });
  if (!category) throw new NotFoundError('Category not found.');
  return category;
}

/**
 * Gives a category its own table, or replaces it: all four rows at once. Like the default
 * table, it changes only what later tickets get. Written to the audit log.
 */
export async function setCategoryTargets(
  actorId: number,
  categoryId: number,
  input: UpdateSlaTargetsRequest,
): Promise<CategorySla> {
  const category = await findCategory(categoryId);
  const before = await categoryTargets(categoryId);

  await prisma.$transaction(
    input.targets.map(({ priority, responseMinutes, resolutionMinutes }) =>
      prisma.categorySlaTarget.upsert({
        where: { categoryId_priority: { categoryId, priority } },
        update: { responseMinutes, resolutionMinutes },
        create: { categoryId, priority, responseMinutes, resolutionMinutes },
      }),
    ),
  );

  const after = (await categoryTargets(categoryId))!;
  await recordAudit({
    actorId,
    action: 'SLA_TARGETS_UPDATED',
    entityType: 'Category',
    entityId: categoryId,
    // before null = the category used the default table until now.
    details: { category: category.name, before, after },
  });
  return { category, targets: after };
}

/**
 * The category uses the default table again: its own rows are deleted. Nothing happens
 * (and nothing is logged) if it had none.
 */
export async function removeCategoryTargets(actorId: number, categoryId: number): Promise<void> {
  const category = await findCategory(categoryId);
  const before = await categoryTargets(categoryId);
  if (!before) return;

  await prisma.categorySlaTarget.deleteMany({ where: { categoryId } });
  await recordAudit({
    actorId,
    action: 'SLA_TARGETS_UPDATED',
    entityType: 'Category',
    entityId: categoryId,
    // after null = from now on the category uses the default table.
    details: { category: category.name, before, after: null },
  });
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
