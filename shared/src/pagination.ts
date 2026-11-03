import { z } from 'zod';

// Shared shape for every list endpoint (docs/api-conventions.md §3).

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/** `?page=2&pageSize=20`, with the defaults applied when they are left out. */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

/**
 * Wraps a list of items with the numbers a page control needs.
 * Used as `pageSchema(userSchema)`, which gives a fully typed response schema.
 */
export function pageSchema<T extends z.ZodType>(itemSchema: T) {
  return z.object({
    items: z.array(itemSchema),
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
    total: z.number().int().nonnegative(),
  });
}

export type Page<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
};
