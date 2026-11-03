// Reads route parameters such as the `:id` in /api/users/:id.
import { MAX_ID } from '@stubbi/shared';
import { NotFoundError } from './errors.ts';

/**
 * Turns a route parameter into a positive integer ID.
 *
 * Anything else ("abc", "0", "-3", "1.5", "007", a number too large for the database)
 * can't be the ID of an existing record, so it answers 404 NOT_FOUND like an unknown
 * ID would. `resource` only shapes the message, e.g. "User not found.".
 */
export function parseIdParam(value: unknown, resource = 'Resource'): number {
  if (typeof value === 'string' && /^[1-9][0-9]*$/.test(value)) {
    const id = Number(value);
    if (id <= MAX_ID) return id;
  }
  throw new NotFoundError(`${resource} not found.`);
}
