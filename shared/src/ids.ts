import { z } from 'zod';

// Database IDs and other small helpers that request schemas share.

/**
 * Database IDs are 32-bit integers (PostgreSQL `integer`). A larger number can't be the ID
 * of anything, and handing one to the database fails with a 500 instead of a clean answer.
 */
export const MAX_ID = 2_147_483_647;

/** An ID in a JSON body, e.g. `"categoryId": 3`. */
export const idSchema = z.number().int().positive().max(MAX_ID, 'This ID does not exist.');

/** An ID in a query string, e.g. `?categoryId=3` (query values always arrive as text). */
export const idQuerySchema = z.coerce
  .number()
  .int()
  .positive()
  .max(MAX_ID, 'This ID does not exist.');

/**
 * A query parameter that may be repeated (`?status=NEW&status=IN_PROGRESS`). Express
 * hands over a plain value when it appears once and a list when it appears more often;
 * this always turns it into a list.
 */
export function oneOrMany<T extends z.ZodType>(item: T) {
  return z
    .union([item, z.array(item)])
    .optional()
    .transform((value) =>
      value === undefined ? undefined : Array.isArray(value) ? value : [value],
    );
}
