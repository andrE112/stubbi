// GET /audit-log (F-28, docs/api-conventions.md "Audit log"): the audit log for admins.
// Reading is all there is: no route changes or deletes an entry. Entries are written by
// lib/audit.ts.
import { Router } from 'express';
import type { AuditLogQuery, PaginationQuery } from '@stubbi/shared';
import { auditLogQuerySchema, paginationQuerySchema } from '@stubbi/shared';
import { requireAuth, requirePasswordChanged, requireRole } from '../../middleware/require-auth.ts';
import { validateQuery } from '../../middleware/validate.ts';
import * as auditService from './audit.service.ts';

export const auditRouter = Router();

// First "who are you?" (401), then "new password set?" (403), then "are you an admin?" (403).
const adminOnly = [requireAuth, requirePasswordChanged, requireRole('ADMIN')];

// The query string is the shared pagination fields plus the filters (`.and` = both).
const listQuerySchema = paginationQuerySchema.and(auditLogQuerySchema);

auditRouter.get('/audit-log', ...adminOnly, validateQuery(listQuerySchema), async (_req, res) => {
  const query = res.locals.query as PaginationQuery & AuditLogQuery;
  res.status(200).json(await auditService.listEntries(query));
});
