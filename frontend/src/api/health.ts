import { healthResponseSchema } from '@stubbi/shared';
import type { HealthResponse } from '@stubbi/shared';

/**
 * Calls GET /api/health.
 *
 * This endpoint doesn't follow the usual success/error split: it answers
 * with the same body shape whether the app is healthy (200) or the database
 * is down (503), so a non-ok status is not an error here. That's why this
 * calls fetch directly instead of the apiFetch wrapper in client.ts, which
 * expects the standard error body on a non-ok response.
 *
 * Returns null only when the API itself couldn't be reached at all
 * (offline, connection refused, ...).
 */
export async function getHealth(): Promise<HealthResponse | null> {
  try {
    const response = await fetch('/api/health', {
      headers: { Accept: 'application/json' },
    });
    const body: unknown = await response.json();
    return healthResponseSchema.parse(body);
  } catch {
    return null;
  }
}
