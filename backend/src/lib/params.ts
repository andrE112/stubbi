// Reads route parameters such as the `:id` in /api/users/:id.
import { NotFoundError } from './errors.ts';

// Database IDs are 32-bit integers (PostgreSQL `integer`). A larger number can't exist,
// and handing one to the database would fail with a 500 instead of a clean 404.
const MAX_ID = 2_147_483_647;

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
