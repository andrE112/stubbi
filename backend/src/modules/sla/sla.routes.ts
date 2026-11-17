// GET/PUT /sla-targets (F-18, docs/api-conventions.md): the SLA targets per priority.
// Admins only.
import { Router } from 'express';
import type { UpdateSlaTargetsRequest } from '@stubbi/shared';
import { updateSlaTargetsRequestSchema } from '@stubbi/shared';
import { requireAuth, requirePasswordChanged, requireRole } from '../../middleware/require-auth.ts';
import { validate } from '../../middleware/validate.ts';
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
