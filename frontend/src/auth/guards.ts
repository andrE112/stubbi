import { redirect } from 'react-router';
import type { PublicUser, Role } from '@stubbi/shared';
import { getCachedUser, refreshSession } from '../api/auth.ts';

// React Router calls every matched route's loader for a navigation in parallel, not
// one after another. Without this, a child route's loader could run its own check
// before the root loader's refreshSession() call (see router.tsx) has finished,
// wrongly deciding "not logged in" on the very first page load. Keeping the promise
// here and sharing it means every loader waits for the same one-time check — and
// once it has resolved, awaiting it again is instant, so refreshSession() only ever
// runs once per page load, exactly as ADR-006 describes.
let sessionReady: Promise<void> | null = null;

export function ensureSessionLoaded(): Promise<void> {
  if (!sessionReady) {
    sessionReady = refreshSession()
      .then(() => undefined)
      .catch(() => undefined);
  }
  return sessionReady;
}

/**
 * Guard for a page that requires a login. Call it at the start of the route's
 * loader. Throws a redirect (which React Router treats as a navigation, not an
 * error) to /login — remembering the page the user wanted in `?from=` — if nobody
 * is logged in, to /change-password if they must set a new password first, or to
 * /two-factor/setup if a Support or Admin account must set up two-factor login.
 * Otherwise returns the current user.
 */
export async function requireUser(request: Request): Promise<PublicUser> {
  await ensureSessionLoaded();
  const user = getCachedUser();
  const url = new URL(request.url);

  if (!user) {
    const from = encodeURIComponent(url.pathname + url.search);
    throw redirect(`/login?from=${from}`);
  }

  if (user.mustChangePassword && url.pathname !== '/change-password') {
    throw redirect('/change-password');
  }

  // Support and Admin set up two-factor login before anything else (ADR-010).
  if (!user.mustChangePassword && user.mustSetUpTwoFactor && url.pathname !== '/two-factor/setup') {
    throw redirect('/two-factor/setup');
  }

  return user;
}

/** Guard for /login: sends an already-logged-in user back into the app instead of
 * showing the form again. */
export async function redirectIfAuthenticated(): Promise<void> {
  await ensureSessionLoaded();
  const user = getCachedUser();
  if (user) {
    throw redirect(firstPageFor(user));
  }
}

/** Where a person goes after logging in: a forced step first, otherwise the dashboard. */
export function firstPageFor(user: PublicUser): string {
  if (user.mustChangePassword) return '/change-password';
  if (user.mustSetUpTwoFactor) return '/two-factor/setup';
  return '/';
}

/**
 * Restricts a page to specific roles. Call it right after requireUser() in a loader,
 * e.g. `requireRole(user, ['ADMIN'])`; anyone else is sent to /forbidden.
 */
export function requireRole(user: PublicUser, allowedRoles: Role[]): void {
  if (!allowedRoles.includes(user.role)) {
    throw redirect('/forbidden');
  }
}

/**
 * Turns the `?from=` value (set by requireUser() when it sent a logged-out visitor to
 * the login page) into a safe place to go after logging in.
 *
 * Checking only for a leading "/" is not enough: "//evil.example" and "/\evil.example"
 * also start with one, and browsers treat them as another site. Resolving the value
 * against our own address and comparing origins rules that out, so a crafted link
 * can't bounce someone to a copy of the login page after they signed in here.
 */
export function safeRedirectTarget(from: string | null | undefined): string {
  if (!from) return '/';

  try {
    const target = new URL(from, window.location.origin);
    if (target.origin !== window.location.origin) return '/';
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return '/';
  }
}
