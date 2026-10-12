// Extra CSRF protection for /api/auth/* (ADR-006, docs/api-conventions.md §5).
// The access token already rules out CSRF for every other route (it travels in a
// header, which browsers never attach on their own), but the refresh cookie is sent
// automatically, so the state-changing auth routes also check where the request
// claims to come from.
import type { NextFunction, Request, Response } from 'express';
import { HttpError } from '../lib/errors.ts';

const UNSAFE_METHODS = new Set(['POST', 'PATCH', 'DELETE']);

/**
 * Rejects cross-origin POST/PATCH/DELETE requests to /api/auth/*. A request with no
 * `Origin` header at all (curl, server-to-server calls, same-site navigations in some
 * browsers, and every test in this project) is allowed through.
 */
export function originCheck(req: Request, _res: Response, next: NextFunction) {
  if (!UNSAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  const origin = req.header('origin');
  if (!origin) {
    next();
    return;
  }

  // req.protocol already accounts for "trust proxy" if that's ever configured;
  // host includes the port, matching what a browser puts in the Origin header.
  const expected = `${req.protocol}://${req.get('host')}`;
  if (origin !== expected) {
    throw new HttpError(403, 'FORBIDDEN', 'Cross-origin request rejected.');
  }

  next();
}
