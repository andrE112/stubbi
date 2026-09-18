// notFoundHandler catches unmatched /api routes; errorHandler is Express's error middleware,
// mounted last so every thrown or rejected error in a route ends up here (docs/architecture.md
// §5.2, error shape in docs/api-conventions.md §4).
import type { NextFunction, Request, Response } from 'express';
import type { ApiError } from '@stubbi/shared';
import { HttpError } from '../lib/errors.ts';
import { logger } from '../lib/logger.ts';

export function notFoundHandler(req: Request, res: Response) {
  // Mounted under /api, so req.path lacks that prefix; baseUrl + path gives the full path.
  const body: ApiError = {
    error: { code: 'NOT_FOUND', message: `No route for ${req.method} ${req.baseUrl}${req.path}.` },
  };
  res.status(404).json(body);
}

// express.json() reports problems with the request body (invalid JSON, body too large, ...)
// as errors that carry an HTTP status and a `type` string describing the problem.
type BodyParserError = Error & { status: number; type: string };

function isBodyParserError(err: unknown): err is BodyParserError {
  return (
    err instanceof Error &&
    typeof (err as Partial<BodyParserError>).status === 'number' &&
    typeof (err as Partial<BodyParserError>).type === 'string'
  );
}

function bodyErrorMessage(err: BodyParserError): string {
  if (err.status === 413) return 'The request body is too large.';
  if (err.type === 'entity.parse.failed') return 'The request body is not valid JSON.';
  return 'The request body could not be read.';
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

  // A problem with what the client sent, not with the server: answer with its 4xx status.
  if (isBodyParserError(err) && err.status >= 400 && err.status < 500) {
    const body: ApiError = {
      error: {
        code: err.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR',
        message: bodyErrorMessage(err),
      },
    };
    res.status(err.status).json(body);
    return;
  }

  // Anything else is unexpected: log the details for debugging, but never leak them to the client.
  logger.error('unhandled error', {
    requestId: res.locals.requestId,
    method: req.method,
    path: req.originalUrl,
    message: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  const body: ApiError = {
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' },
  };
  res.status(500).json(body);
}
