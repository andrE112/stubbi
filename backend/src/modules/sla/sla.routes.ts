// GET/PUT /sla-targets (F-18, docs/api-conventions.md): the SLA targets per priority.
// GET /sla-targets/categories, PUT/DELETE /sla-targets/categories/:id: a category's own
// table (ADR-013). Admins only.
import { Router } from 'express';
import type { UpdateSlaTargetsRequest } from '@stubbi/shared';
import { updateSlaTargetsRequestSchema } from '@stubbi/shared';
import { requireAuth, requirePasswordChanged, requireRole } from '../../middleware/require-auth.ts';
import { validate } from '../../middleware/validate.ts';
import { parseIdParam } from '../../lib/params.ts';
import * as slaService from './sla.service.ts';

export const slaRouter = Router();

// The same order as everywhere: 401, then PASSWORD_CHANGE_REQUIRED, then the role check.
const adminOnly = [requireAuth, requirePasswordChanged, requireRole('ADMIN')];

slaRouter.get('/sla-targets', ...adminOnly, async (_req, res) => {
  res.status(200).json(await slaService.listTargets());
});

// PUT because the body is the complete set of targets, which replaces the old one.
slaRouter.put(
  '/sla-targets',
  ...adminOnly,
  validate(updateSlaTargetsRequestSchema),
  async (req, res) => {
    const input = req.body as UpdateSlaTargetsRequest;
    res.status(200).json(await slaService.updateTargets(req.auth!.userId, input));
  },
);

// The categories that have their own table (ADR-013).
slaRouter.get('/sla-targets/categories', ...adminOnly, async (_req, res) => {
  res.status(200).json(await slaService.listCategoryTargets());
});

// PUT: the body is the category's complete table, which replaces the old one (or is its
// first). The same rules as the default table.
slaRouter.put(
  '/sla-targets/categories/:id',
  ...adminOnly,
  validate(updateSlaTargetsRequestSchema),
  async (req, res) => {
    const id = parseIdParam(req.params.id, 'Category');
    const input = req.body as UpdateSlaTargetsRequest;
    res.status(200).json(await slaService.setCategoryTargets(req.auth!.userId, id, input));
  },
);

// The category uses the default table again.
slaRouter.delete('/sla-targets/categories/:id', ...adminOnly, async (req, res) => {
  const id = parseIdParam(req.params.id, 'Category');
  await slaService.removeCategoryTargets(req.auth!.userId, id);
  res.status(204).end();
});
