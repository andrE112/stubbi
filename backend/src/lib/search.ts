// Helpers for text searches in lists (users, tickets).

/**
 * Prisma's `contains` becomes a SQL `LIKE '%text%'`, where `%` and `_` are wildcards
 * and are not escaped for us. A backslash in front turns them (and the backslash
 * itself) into plain characters, so searching for "50%" finds "50%" and not everything.
 */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}
