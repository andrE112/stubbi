// Writes down what admins change, so an account or settings change can be traced
// back later (docs/architecture.md §12 "Repudiation"). Entries are only ever added,
// never changed or deleted.
import type { AuditAction, AuditEntityType } from '@stubbi/shared';
import type { Prisma } from '../generated/prisma/client.ts';
import { prisma } from '../db.ts';
import { logger } from './logger.ts';

type AuditEntry = {
  /** The admin who did it. */
  actorId: number;
  action: AuditAction;
  /** What was changed, e.g. 'User' or 'Category'. */
  entityType: AuditEntityType;
  entityId: number;
  /** Extra context, e.g. which fields changed. Never put a password in here. */
  details?: Record<string, unknown>;
};

/**
 * Records one action. Call it right after the change succeeded.
 *
 * A failure here is logged but never passed on: an admin's change that already
 * happened should not look like it failed because the note about it could not be
 * written.
 */
export async function recordAudit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: entry.actorId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        // Prisma's Json column takes a plain object; `undefined` leaves it empty.
        details: entry.details ? (entry.details as Prisma.InputJsonObject) : undefined,
      },
    });
  } catch (err: unknown) {
    logger.error('failed to write audit entry', {
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}
