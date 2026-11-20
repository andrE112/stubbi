// Route protection in two layers (ADR-007, docs/architecture.md §8 "Three checks"):
// requireAuth checks the access token, requireRole checks the role, and
// requirePasswordChanged blocks everything until a temporary password is replaced and,
// for Support and Admin, two-factor login is set up (ADR-010).
import type { NextFunction, Request, Response } from 'express';
import type { Role } from '@stubbi/shared';
import { verifyAccessToken } from '../lib/tokens.ts';
import { HttpError } from '../lib/errors.ts';

/**
 * Reads the `Authorization: Bearer <token>` header, verifies it, and sets `req.auth`.
 * No database lookup: the token's signature is proof enough (ADR-006).
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.header('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined;

  const claims = token ? await verifyAccessToken(token) : null;
  if (!claims) {
    throw new HttpError(401, 'UNAUTHENTICATED', 'You must be logged in to do that.');
  }

  req.auth = {
    userId: claims.userId,
    role: claims.role,
    mustChangePassword: claims.mustChangePassword,
    mustSetUpTwoFactor: claims.mustSetUpTwoFactor,
    tokenExpiresAt: claims.expiresAt,
  };
  next();
}

/** Must run after requireAuth. Only lets the listed roles continue. */
export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      throw new HttpError(403, 'FORBIDDEN', 'You are not allowed to do that.');
    }
    next();
  };
}

/**
 * Must run after requireAuth. Blocks every route except the few a user with a
 * temporary password is still allowed to call (ADR-007): GET /auth/me,
 * POST /auth/password and POST /auth/logout don't mount this middleware, so it never
 * applies there. The same for a Support or Admin account without two-factor login
 * (ADR-010): only the two-factor setup routes (requireNewPassword) work until it is on.
 */
export function requirePasswordChanged(req: Request, res: Response, next: NextFunction) {
  requireNewPassword(req, res, () => {
    if (req.auth?.mustSetUpTwoFactor) {
      throw new HttpError(
        403,
        'TWO_FACTOR_SETUP_REQUIRED',
        'You must set up two-factor login first.',
      );
    }
    next();
  });
}

/**
 * Must run after requireAuth. Only the temporary-password check: for the two-factor
 * setup routes, which a Support or Admin account must reach before anything else.
 */
export function requireNewPassword(req: Request, _res: Response, next: NextFunction) {
  if (req.auth?.mustChangePassword) {
    throw new HttpError(403, 'PASSWORD_CHANGE_REQUIRED', 'You must set a new password first.');
  }
  next();
}
