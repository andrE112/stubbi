import { authResponseSchema, publicUserSchema } from '@stubbi/shared';
import type { AuthResponse, ChangePasswordRequest, LoginRequest, PublicUser } from '@stubbi/shared';
import { apiFetch, clearAccessToken, setAccessToken, setSessionLostHandler } from './client.ts';

// The most recently known user, kept outside React in a plain module variable (like
// the access token in client.ts). Route loaders are plain functions, not components,
// so they can't use React context (frontend/src/auth/AuthContext.tsx) — they read this
// instead to decide whether a page requires logging in. It's updated by every function
// below that gets a fresh user from the server, and cleared on logout.
let cachedUser: PublicUser | null = null;

/** The last user seen by login, refreshSession, changePassword or getCurrentUser — or
 * null if logged out. Reads the cached value only, never calls the API. */
export function getCachedUser(): PublicUser | null {
  return cachedUser;
}

// When a refresh fails the login is over, so the remembered user has to go too.
// Otherwise the route guards would keep letting the person onto protected pages
// whose data then fails with 401.
setSessionLostHandler(() => {
  cachedUser = null;
});

function applyAuthResponse(response: AuthResponse): AuthResponse {
  setAccessToken(response.accessToken);
  cachedUser = response.user;
  return response;
}

/** POST /api/auth/login. On success, the server also sets the refresh cookie. */
export async function login(credentials: LoginRequest): Promise<AuthResponse> {
  const response = await apiFetch('/auth/login', authResponseSchema, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials),
  });
  return applyAuthResponse(response);
}

/** POST /api/auth/refresh. Uses the refresh cookie only; no body to send. */
export async function refreshSession(): Promise<AuthResponse> {
  const response = await apiFetch('/auth/refresh', authResponseSchema, { method: 'POST' });
  return applyAuthResponse(response);
}

/** POST /api/auth/password. Returns a new access token, since the old one's
 * `mustChangePassword` claim is now stale. */
export async function changePassword(data: ChangePasswordRequest): Promise<AuthResponse> {
  const response = await apiFetch('/auth/password', authResponseSchema, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return applyAuthResponse(response);
}

/** GET /api/auth/me. */
export async function getCurrentUser(): Promise<PublicUser> {
  const user = await apiFetch('/auth/me', publicUserSchema);
  cachedUser = user;
  return user;
}

/** POST /api/auth/logout. Clears the local token and cached user even if the
 * request itself fails (e.g. the network is down) — the user still wants to leave. */
export async function logout(): Promise<void> {
  try {
    await apiFetch<void>('/auth/logout', { parse: () => undefined }, { method: 'POST' });
  } finally {
    clearAccessToken();
    cachedUser = null;
  }
}
