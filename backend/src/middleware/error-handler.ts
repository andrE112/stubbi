// notFoundHandler catches unmatched /api routes; errorHandler is Express's error middleware,
// mounted last so every thrown or rejected error in a route ends up here (docs/architecture.md
// §5.2, error shape in docs/api-conventions.md §4).
import type { NextFunction, Request, Response } from 'express';
import type { ApiError } from '@stubbi/shared';
import { HttpError } from '../lib/errors.ts';
import { logger } from '../lib/logger.ts';

export function notFoundHandler(req: Request, res: Response) {
  const body: ApiError = {
    error: { code: 'NOT_FOUND', message: `No route for ${req.method} ${req.path}.` },
  };
  res.status(404).json(body);
}

// Express recognises an error middleware by it taking four parameters, so `next` stays
// even though it's only used when a response has already started.
export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof HttpError) {
    const body: ApiError = {
      error: { code: err.code, message: err.message, details: err.details },
    };
    res.status(err.status).json(body);
    return;
  }

  if (err instanceof SyntaxError) {
    // express.json() throws a SyntaxError with these extra fields when the body isn't valid JSON.
    const parseError = err as SyntaxError & { status?: number; type?: string };
    if (parseError.status === 400 && parseError.type === 'entity.parse.failed') {
      const body: ApiError = {
        error: { code: 'VALIDATION_ERROR', message: 'The request body is not valid JSON.' },
      };
      res.status(400).json(body);
      return;
    }
  }

  // Anything else is unexpected: log the details for debugging, but never leak them to the client.
  logger.error('unhandled error', {
    requestId: res.locals.requestId,
    method: req.method,
    path: req.path,
    message: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  const body: ApiError = {
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' },
  };
  res.status(500).json(body);
}
