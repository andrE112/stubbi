// /reports endpoints (F-16, F-17, docs/api-conventions.md): the admin dashboard's figures,
// the report for a range of days, and its CSV export. Admins only.
import { Router } from 'express';
import type { ReportRange } from '@stubbi/shared';
import { reportRangeQuerySchema } from '@stubbi/shared';
import { requireAuth, requirePasswordChanged, requireRole } from '../../middleware/require-auth.ts';
import { validateQuery } from '../../middleware/validate.ts';
import * as reportsService from './reports.service.ts';

export const reportsRouter = Router();

// First "who are you?" (401), then "new password set?" (403), then "are you an admin?" (403).
const adminOnly = [requireAuth, requirePasswordChanged, requireRole('ADMIN')];

reportsRouter.get('/reports/overview', ...adminOnly, async (_req, res) => {
  res.status(200).json(await reportsService.getOverview());
});

reportsRouter.get(
  '/reports/summary',
  ...adminOnly,
  validateQuery(reportRangeQuerySchema),
  async (_req, res) => {
    const range = res.locals.query as ReportRange;
    res.status(200).json(await reportsService.getSummary(range));
  },
);

// Answers with a file instead of JSON. "Content-Disposition: attachment" tells a browser
// to save it under the given name. The name is built from the two checked dates only.
reportsRouter.get(
  '/reports/tickets.csv',
  ...adminOnly,
  validateQuery(reportRangeQuerySchema),
  async (_req, res) => {
    const range = res.locals.query as ReportRange;
    const { fileName, csv } = await reportsService.exportTickets(range);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.status(200).send(csv);
  },
);
