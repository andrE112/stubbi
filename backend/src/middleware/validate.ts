// Checks a request body or query string against a shared Zod schema before a route handler
// runs (docs/architecture.md §5.3 "Validation", docs/api-conventions.md §4).
import type { NextFunction, Request, Response } from 'express';
import type { ZodError, ZodType } from 'zod';
import { ValidationError } from '../lib/errors.ts';

/** One `details` entry per invalid field, in the shape of docs/api-conventions.md §4. */
function toValidationError(error: ZodError): ValidationError {
  const details = error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
  return new ValidationError('The request contains invalid fields.', details);
}

/**
 * Returns middleware that parses `req.body` with `schema`. On success, `req.body` is
 * replaced with the parsed value (trimmed, lower-cased, etc. per the schema), so routes
 * can trust it. On failure it throws `ValidationError`, which `errorHandler` turns into
 * a 400 response with one `details` entry per field.
 */
export function validate(schema: ZodType) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      throw toValidationError(result.error);
    }

    req.body = result.data;
    next();
  };
}

/**
 * The same for the query string (`?page=2&role=ADMIN`). Express 5 doesn't allow
 * `req.query` to be replaced, so the parsed result is stored in `res.locals.query`
 * instead; the route reads it from there, already converted by the schema (defaults
 * applied, "true" turned into `true`, and so on).
 */
export function validateQuery(schema: ZodType) {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      throw toValidationError(result.error);
    }

    res.locals.query = result.data;
    next();
  };
}
