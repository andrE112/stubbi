// GET /users/:id/stats: a person's profile statistics (F-22, docs/api-conventions.md).
// Everyone may read their own; an admin anyone's. The service checks which (403 otherwise).
import { Router } from 'express';
import { parseIdParam } from '../../lib/params.ts';
import { requireAuth, requirePasswordChanged } from '../../middleware/require-auth.ts';
import * as statsService from './stats.service.ts';

export const statsRouter = Router();

statsRouter.get('/users/:id/stats', requireAuth, requirePasswordChanged, async (req, res) => {
  const id = parseIdParam(req.params.id, 'User');
  res.status(200).json(await statsService.getUserStats(req.auth!, id));
});
