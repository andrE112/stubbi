import { apiErrorSchema } from '@stubbi/shared';

// The minimal shape we need from a Zod schema: parse unknown data into T, or
// throw. Written as our own small type instead of importing `zod` here,
// since every schema we use already comes from @stubbi/shared (which
// depends on zod itself) — one less package for the frontend to import.
type Schema<T> = { parse: (data: unknown) => T };

/**
 * Thrown by apiFetch when the API responds with a non-ok status and the
 * standard error body (docs/api-conventions.md §4).
 */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Calls a JSON endpoint under /api and parses the response body with the
 * given schema. Requests are same-origin, so the browser sends the session
 * cookie automatically and no base URL is needed (docs/architecture.md §1).
 */
export async function apiFetch<T>(path: string, schema: Schema<T>, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...init?.headers,
    },
  });

  // 204 No Content (e.g. after a DELETE) has no body: the schema receives `undefined`.
  if (response.status === 204) {
    return schema.parse(undefined);
  }

  // An error page from a proxy (e.g. while the backend restarts) may not be JSON at all.
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const parsedError = apiErrorSchema.safeParse(body);
    if (parsedError.success) {
      const { code, message } = parsedError.data.error;
      throw new ApiRequestError(response.status, code, message);
    }
    // The server didn't return the expected error shape either.
    throw new ApiRequestError(
      response.status,
      'INTERNAL_ERROR',
      'The server returned an unexpected error.',
    );
  }

  return schema.parse(body);
}
