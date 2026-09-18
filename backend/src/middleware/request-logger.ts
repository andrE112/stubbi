// Gives every request an ID and logs it when the response finishes (docs/architecture.md §5.3).
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { logger } from '../lib/logger.ts';

export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const requestId = randomUUID();
  // res.locals holds per-request data; other middleware and the error handler read it back.
  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const startedAt = Date.now();
  res.on('finish', () => {
    logger.info('request completed', {
      requestId,
      method: req.method,
      // originalUrl keeps the full path (e.g. /api/health); routers strip their mount prefix from req.path.
      path: req.originalUrl,
      status: res.statusCode,
      durationMs: Date.now() - startedAt,
    });
  });

  next();
}
