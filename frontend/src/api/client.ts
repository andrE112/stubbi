import { apiErrorSchema, authResponseSchema } from '@stubbi/shared';
import type { ApiError } from '@stubbi/shared';

// The minimal shape we need from a Zod schema: parse unknown data into T, or
// throw. Written as our own small type instead of importing `zod` here,
// since every schema we use already comes from @stubbi/shared (which
// depends on zod itself) — one less package for the frontend to import.
type Schema<T> = { parse: (data: unknown) => T };

// One entry of the `details` array an API error can include (docs/api-conventions.md §4),
// e.g. { path: "email", message: "Enter a valid email address." }.
export type ApiErrorDetail = NonNullable<ApiError['error']['details']>[number];

/**
 * Thrown by apiFetch when the API responds with a non-ok status and the
 * standard error body (docs/api-conventions.md §4).
 */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorDetail[];

  constructor(status: number, code: string, message: string, details?: ApiErrorDetail[]) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

// The access token (ADR-006): a JWT, valid for a few minutes, kept only in this
// module-level variable. Never in localStorage, so an XSS bug can't read it after
// the page is closed and reopened — it simply won't be there any more.
let accessToken: string | null = null;

export function setAccessToken(token: string): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function clearAccessToken(): void {
  accessToken = null;
}

// Called when a refresh fails, which means the login is really over (the refresh
// cookie expired, was revoked, or the account was deactivated). auth.ts registers a
// handler here to forget the cached user as well, so the app stops showing pages as
// if someone were still logged in. A callback avoids client.ts importing auth.ts,
// which imports client.ts.
let onSessionLost: (() => void) | null = null;

export function setSessionLostHandler(handler: () => void): void {
  onSessionLost = handler;
}

// Several requests can get a 401 at the same time (e.g. a page that fires off
// multiple fetches once the access token has expired). Without this, each one
// would start its own POST /api/auth/refresh. Keeping the in-flight promise here
// and reusing it means a whole burst of 401s only triggers one refresh call: the
// "single-flight" pattern.
let refreshPromise: Promise<boolean> | null = null;

// Tries to get a new access token using the httpOnly refresh cookie. Resolves to
// true if it worked (a new token is now set) or false if the refresh itself failed
// (e.g. the cookie is missing or expired), in which case the caller should give up
// and let the original 401 through.
function refreshAccessToken(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = apiFetch('/auth/refresh', authResponseSchema, { method: 'POST' })
      .then((response) => {
        setAccessToken(response.accessToken);
        return true;
      })
      .catch(() => {
        clearAccessToken();
        onSessionLost?.();
        return false;
      })
      .finally(() => {
        // Cleared so the *next* 401 (possibly minutes later) starts a fresh refresh
        // instead of reusing this already-settled one forever.
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

/**
 * Sends a request to the API with the access token, and hands back the successful
 * response as it is, without reading its body. apiFetch() below builds on it for JSON
 * answers; a file download (api/attachments.ts) uses it directly, since a file is not
 * JSON. A failed request throws an ApiRequestError. Requests are same-origin, so the
 * browser sends the session cookie automatically and no base URL is needed
 * (docs/architecture.md §1).
 *
 * `isRetry` is only ever set by this function itself, when it retries a request
 * after a refresh: callers never need to pass it.
 */
export async function apiRequest(
  path: string,
  init?: RequestInit,
  isRetry = false,
): Promise<Response> {
  // No Content-Type here on purpose: each caller sets its own (JSON callers send
  // 'application/json'). For a FormData body the browser adds the right one by itself,
  // including the "boundary" that separates the parts of the form.
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...init?.headers,
    },
  });

  if (response.ok) {
    return response;
  }

  // An expired access token (docs/api-conventions.md §5): refresh it once and
  // retry this same request once. Login and refresh itself are excluded, since a
  // 401 there means wrong credentials or an invalid refresh cookie, not an
  // expired access token.
  const canRetryWithRefresh =
    response.status === 401 && !isRetry && path !== '/auth/login' && path !== '/auth/refresh';

  if (canRetryWithRefresh) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return apiRequest(path, init, true);
    }
  }

  // An error page from a proxy (e.g. while the backend restarts) may not be JSON at all.
  const body: unknown = await response.json().catch(() => null);
  const parsedError = apiErrorSchema.safeParse(body);
  if (parsedError.success) {
    const { code, message, details } = parsedError.data.error;
    throw new ApiRequestError(response.status, code, message, details);
  }
  // The server didn't return the expected error shape either.
  throw new ApiRequestError(
    response.status,
    'INTERNAL_ERROR',
    'The server returned an unexpected error.',
  );
}

/**
 * Calls a JSON endpoint under /api and parses the response body with the
 * given schema.
 */
export async function apiFetch<T>(path: string, schema: Schema<T>, init?: RequestInit): Promise<T> {
  const response = await apiRequest(path, init);

  // 204 No Content (e.g. after a DELETE) has no body: the schema receives `undefined`.
  if (response.status === 204) {
    return schema.parse(undefined);
  }

  const body: unknown = await response.json().catch(() => null);
  return schema.parse(body);
}
