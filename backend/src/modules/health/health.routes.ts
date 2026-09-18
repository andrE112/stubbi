// GET /api/health: reports whether the process is up and can reach the database
// (docs/api-conventions.md §2 resource overview).
import { Router } from 'express';
import type { HealthResponse } from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { logger } from '../../lib/logger.ts';

export const healthRouter = Router();

healthRouter.get('/health', async (req, res) => {
  try {
    // A trivial query: it only proves the database is reachable, nothing more.
    await prisma.$queryRaw`SELECT 1`;
    const body: HealthResponse = { status: 'ok', database: 'ok' };
    res.status(200).json(body);
  } catch (err) {
    logger.error('health check failed', {
      requestId: res.locals.requestId,
      message: err instanceof Error ? err.message : String(err),
    });
    const body: HealthResponse = { status: 'error', database: 'unreachable' };
    res.status(503).json(body);
  }
});
