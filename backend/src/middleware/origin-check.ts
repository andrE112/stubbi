// Extra CSRF protection for /api/auth/* (ADR-006, docs/api-conventions.md §5).
// The access token already rules out CSRF for every other route (it travels in a
// header, which browsers never attach on their own), but the refresh cookie is sent
// automatically, so the state-changing auth routes also check where the request
// claims to come from.
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.ts';
import { HttpError } from '../lib/errors.ts';

const UNSAFE_METHODS = new Set(['POST', 'PATCH', 'DELETE']);

/**
 * Rejects cross-origin POST/PATCH/DELETE requests to /api/auth/*.
 *
 * The expected value comes from APP_ORIGIN, not from the request's own Host header:
 * the browser always talks to the Vite dev server or nginx, which forward the request
 * to this server under a different address, so Host says nothing about where the user
 * actually is.
 *
 * A request with no `Origin` header at all (curl, server-to-server calls, and the
 * tests in this project) is allowed through: browsers always send it on the
 * cross-site requests this guard is meant to stop.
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

  if (origin !== config.appOrigin) {
    throw new HttpError(403, 'FORBIDDEN', 'Cross-origin request rejected.');
  }

  next();
}
