import { userStatsSchema } from '@stubbi/shared';
import type { UserStats } from '@stubbi/shared';
import { apiFetch } from './client.ts';

/**
 * GET /api/users/:id/stats: a person's profile statistics (F-22). Everyone may ask for
 * their own; an admin for anyone's. The answer's `kind` says which numbers it holds.
 */
export function getUserStats(id: number): Promise<UserStats> {
  return apiFetch(`/users/${id}/stats`, userStatsSchema);
}
