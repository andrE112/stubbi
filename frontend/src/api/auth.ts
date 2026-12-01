import { authResponseSchema, loginResponseSchema, publicUserSchema } from '@stubbi/shared';
import type {
  AuthResponse,
  ChangePasswordRequest,
  LoginCodeRequest,
  LoginRequest,
  PublicUser,
  ForgotPasswordRequest,
  SetPasswordRequest,
} from '@stubbi/shared';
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

/**
 * POST /api/auth/login. 'signed-in': the server also set the refresh cookie.
 * 'code-needed': two-factor login is on (ADR-010); the server set a short-lived challenge
 * cookie, and loginWithCode() finishes the login.
 */
export async function login(credentials: LoginRequest): Promise<'signed-in' | 'code-needed'> {
  const response = await apiFetch('/auth/login', loginResponseSchema, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials),
  });
  if ('twoFactorRequired' in response) return 'code-needed';
  applyAuthResponse(response);
  return 'signed-in';
}

/** POST /api/auth/login/code: the code from the app (or a recovery code) after the password. */
export async function loginWithCode(data: LoginCodeRequest): Promise<AuthResponse> {
  const response = await apiFetch('/auth/login/code', authResponseSchema, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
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

// A 204 answer has no body to check.
const noContent = { parse: () => undefined };

/**
 * POST /api/auth/password-forgotten (ADR-012): asks for a link by email. The API answers
 * the same whether or not the email belongs to an account.
 */
export function requestPasswordLink(data: ForgotPasswordRequest): Promise<void> {
  return apiFetch<void>('/auth/password-forgotten', noContent, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

/**
 * POST /api/auth/password-token (ADR-012): chooses a password with an emailed link. Every
 * session of the person ends, so this browser forgets its login too; the next login asks
 * for the two-factor code as usual.
 */
export async function setPasswordWithLink(data: SetPasswordRequest): Promise<void> {
  await apiFetch<void>('/auth/password-token', noContent, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  clearAccessToken();
  cachedUser = null;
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
