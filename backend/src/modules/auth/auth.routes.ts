// POST /auth/login | refresh | logout, GET /auth/me, POST /auth/password
// (ADR-006, docs/api-conventions.md §5).
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { Request, Response } from 'express';
import type { ApiError, AuthResponse, PublicUser } from '@stubbi/shared';
import { changePasswordRequestSchema, loginRequestSchema } from '@stubbi/shared';
import { config } from '../../config.ts';
import { prisma } from '../../db.ts';
import { HttpError } from '../../lib/errors.ts';
import { requireAuth } from '../../middleware/require-auth.ts';
import { validate } from '../../middleware/validate.ts';
import * as authService from './auth.service.ts';

export const authRouter = Router();

const REFRESH_COOKIE_NAME = 'stubbi_refresh';
// The cookie options that stay the same whether we're setting or clearing it
// (docs/api-conventions.md §5: HttpOnly, SameSite=Strict, Path=/api/auth).
const refreshCookieOptions = {
  httpOnly: true,
  sameSite: 'strict' as const,
  path: '/api/auth',
  secure: config.cookieSecure,
};

function setRefreshCookie(res: Response, token: string, expiresAt: Date) {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    ...refreshCookieOptions,
    maxAge: expiresAt.getTime() - Date.now(),
  });
}

function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions);
}

function sendAuthResponse(
  res: Response,
  status: number,
  result: { accessToken: string; user: PublicUser },
) {
  const body: AuthResponse = { accessToken: result.accessToken, user: result.user };
  res.status(status).json(body);
}

/** Replies 429 TOO_MANY_REQUESTS in the standard error shape used everywhere else. */
function tooManyRequests(_req: Request, res: Response) {
  const body: ApiError = {
    error: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Please try again later.' },
  };
  res.status(429).json(body);
}

// Two independent limiters, as ADR-006's "login rate limiting per IP and per email"
// asks for: an attacker spreading guesses across many emails is still capped by IP,
// and one spread across many IPs is still capped per email.
//
// Every request in the integration tests comes from the same IP, so a real limit
// would make the test suite fail depending on how many login attempts earlier tests
// happened to make. `skip` turns the limiters off under test, the same way
// lib/logger.ts silences logging there; dev and production keep the real limit.
// The test that checks the limit itself sets ENABLE_RATE_LIMIT=true while it runs.
// `skip` is evaluated per request, so switching the variable takes effect immediately.
const skipInTest = () => config.nodeEnv === 'test' && process.env.ENABLE_RATE_LIMIT !== 'true';

const loginIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.loginRateLimit,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  handler: tooManyRequests,
});

const loginEmailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.loginRateLimit,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  // Body parsing (express.json()) already ran by the time this route middleware
  // executes, but the body hasn't been validated yet, so fall back to a constant
  // key rather than crash on a missing/non-string email.
  keyGenerator: (req: Request) =>
    typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'unknown',
  handler: tooManyRequests,
});

authRouter.post(
  '/auth/login',
  loginIpLimiter,
  loginEmailLimiter,
  validate(loginRequestSchema),
  async (req, res) => {
    const { email, password } = req.body as { email: string; password: string };
    const result = await authService.login(email, password);

    setRefreshCookie(res, result.refreshToken, result.refreshTokenExpiresAt);
    sendAuthResponse(res, 200, result);
  },
);

authRouter.post('/auth/refresh', async (req, res) => {
  const presentedToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  if (!presentedToken) {
    throw new HttpError(401, 'UNAUTHENTICATED', 'Your session has expired. Please log in again.');
  }

  const result = await authService.refresh(presentedToken);

  setRefreshCookie(res, result.refreshToken, result.refreshTokenExpiresAt);
  sendAuthResponse(res, 200, result);
});

authRouter.post('/auth/logout', async (req, res) => {
  const presentedToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  if (presentedToken) {
    await authService.logout(presentedToken);
  }

  clearRefreshCookie(res);
  res.status(204).end();
});

authRouter.get('/auth/me', requireAuth, async (req, res) => {
  // Looked up fresh from the database (not just the token's claims), so a user who
  // was deactivated after the token was issued gets 401 instead of stale access.
  const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
  if (!user || !user.isActive) {
    throw new HttpError(401, 'UNAUTHENTICATED', 'You must be logged in to do that.');
  }

  const body: PublicUser = authService.toPublicUser(user);
  res.status(200).json(body);
});

authRouter.post(
  '/auth/password',
  requireAuth,
  validate(changePasswordRequestSchema),
  async (req, res) => {
    const { currentPassword, newPassword } = req.body as {
      currentPassword: string;
      newPassword: string;
    };
    const result = await authService.changePassword(req.auth!.userId, currentPassword, newPassword);

    // The old refresh token was revoked together with every other one, so the caller
    // gets a fresh cookie and stays logged in here.
    setRefreshCookie(res, result.refreshToken, result.refreshTokenExpiresAt);
    sendAuthResponse(res, 200, result);
  },
);
