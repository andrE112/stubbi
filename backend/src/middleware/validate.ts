// Checks a request body against a shared Zod schema before a route handler runs
// (docs/architecture.md §5.3 "Validation", docs/api-conventions.md §4).
import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';
import { ValidationError } from '../lib/errors.ts';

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
      const details = result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      throw new ValidationError('The request contains invalid fields.', details);
    }

    req.body = result.data;
    next();
  };
}
