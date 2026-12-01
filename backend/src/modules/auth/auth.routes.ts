// POST /auth/login | login/code | refresh | logout, GET /auth/me, POST /auth/password,
// and the two-factor settings under /auth/two-factor (ADR-006, ADR-010,
// docs/api-conventions.md §5).
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { Request, Response } from 'express';
import type {
  ApiError,
  AuthResponse,
  LoginCodeRequest,
  ForgotPasswordRequest,
  PasswordAndCodeRequest,
  PublicUser,
  RecoveryCodes,
  SetPasswordRequest,
  TwoFactorSetupRequest,
} from '@stubbi/shared';
import {
  changePasswordRequestSchema,
  enableTwoFactorRequestSchema,
  forgotPasswordRequestSchema,
  loginCodeRequestSchema,
  loginRequestSchema,
  passwordAndCodeRequestSchema,
  setPasswordRequestSchema,
  twoFactorSetupRequestSchema,
} from '@stubbi/shared';
import { config } from '../../config.ts';
import { prisma } from '../../db.ts';
import { HttpError, sessionExpired } from '../../lib/errors.ts';
import {
  requireAuth,
  requireNewPassword,
  requirePasswordChanged,
} from '../../middleware/require-auth.ts';
import { logger } from '../../lib/logger.ts';
import { validate } from '../../middleware/validate.ts';
import * as authService from './auth.service.ts';
import * as passwordLinks from './password-links.service.ts';
import * as twoFactorService from './two-factor.service.ts';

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

// The code step of a two-factor login (ADR-010): a random value that ties the code to the
// correct password a moment ago. Same protection as the refresh cookie, for 5 minutes.
const CHALLENGE_COOKIE_NAME = 'stubbi_login_challenge';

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

// Only failed attempts count (skipSuccessfulRequests: an answer below 400): people who
// log in correctly never lock anybody out.
function failedLoginsPerIp() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.loginRateLimit,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    skip: skipInTest,
    handler: tooManyRequests,
  });
}

const loginIpLimiter = failedLoginsPerIp();
// The code step of two-factor login (ADR-010) has a counter of its own, so a login that
// needs both steps doesn't use up two attempts of the password step's limit.
const loginCodeIpLimiter = failedLoginsPerIp();

const loginEmailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.loginRateLimit,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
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

    if (result.kind === 'code-needed') {
      // No tokens yet: only the challenge for the code step.
      res.cookie(CHALLENGE_COOKIE_NAME, result.challengeToken, {
        ...refreshCookieOptions,
        maxAge: result.challengeExpiresAt.getTime() - Date.now(),
      });
      res.status(200).json({ twoFactorRequired: true });
      return;
    }

    setRefreshCookie(res, result.refreshToken, result.refreshTokenExpiresAt);
    sendAuthResponse(res, 200, result);
  },
);

authRouter.post(
  '/auth/login/code',
  loginCodeIpLimiter,
  validate(loginCodeRequestSchema),
  async (req, res) => {
    const { code } = req.body as LoginCodeRequest;
    const challenge = req.cookies?.[CHALLENGE_COOKIE_NAME] as string | undefined;
    let result: authService.AuthResult;
    try {
      result = await authService.loginWithCode(challenge, code);
    } catch (error) {
      // 401: the challenge is over (ran out, too many wrong codes); the cookie goes too.
      if (error instanceof HttpError && error.status === 401) {
        res.clearCookie(CHALLENGE_COOKIE_NAME, refreshCookieOptions);
      }
      throw error;
    }

    res.clearCookie(CHALLENGE_COOKIE_NAME, refreshCookieOptions);
    setRefreshCookie(res, result.refreshToken, result.refreshTokenExpiresAt);
    sendAuthResponse(res, 200, result);
  },
);

authRouter.post('/auth/refresh', async (req, res) => {
  const presentedToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  if (!presentedToken) {
    throw sessionExpired();
  }

  const result = await authService.refresh(presentedToken);

  setRefreshCookie(res, result.refreshToken, result.refreshTokenExpiresAt);
  sendAuthResponse(res, 200, result);
});

// "Forgot your password?" (ADR-012). Every request counts here, whatever the answer,
// with counters of its own: many requests for one email never block that person's login.
// Per email: a few links per quarter hour are plenty; per IP address: a little more.
const forgotEmailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  keyGenerator: (req: Request) =>
    typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'unknown',
  handler: tooManyRequests,
});
const forgotIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  handler: tooManyRequests,
});

// Always 204, whether the email belongs to an account or not, so nobody can find out
// which emails have accounts. Asking changes nothing about the account.
//
// The answer goes out at once and the link is made and emailed afterwards, in the
// background: otherwise a real account would answer noticeably later (a database write
// and the mail server), and timing the answers would tell which emails have accounts.
authRouter.post(
  '/auth/password-forgotten',
  forgotIpLimiter,
  forgotEmailLimiter,
  validate(forgotPasswordRequestSchema),
  (req, res) => {
    const { email } = req.body as ForgotPasswordRequest;
    res.status(204).end();
    passwordLinks.requestForgottenPassword(email).catch((err: unknown) => {
      logger.error('forgot-password request failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  },
);

// Choosing a password with an emailed link (ADR-012). Failed attempts count against the
// IP address, like failed logins. Doesn't log the person in: the next login still asks
// for their two-factor code.
const setPasswordIpLimiter = failedLoginsPerIp();

authRouter.post(
  '/auth/password-token',
  setPasswordIpLimiter,
  validate(setPasswordRequestSchema),
  async (req, res) => {
    const { token, newPassword } = req.body as SetPasswordRequest;
    await passwordLinks.setPasswordWithLink(token, newPassword);
    res.status(204).end();
  },
);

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

// ---------------------------------------------------------------------------
// Two-factor settings (ADR-010). Setup works with requireNewPassword only: a Support or
// Admin account must reach it before anything else (requirePasswordChanged blocks the
// rest until it is on).
// ---------------------------------------------------------------------------

authRouter.get('/auth/two-factor', requireAuth, requireNewPassword, async (req, res) => {
  res.status(200).json(await twoFactorService.getStatus(req.auth!.userId));
});

authRouter.post(
  '/auth/two-factor/setup',
  requireAuth,
  requireNewPassword,
  validate(twoFactorSetupRequestSchema),
  async (req, res) => {
    const { password } = req.body as TwoFactorSetupRequest;
    res.status(200).json(await twoFactorService.beginSetup(req.auth!.userId, password));
  },
);

authRouter.post(
  '/auth/two-factor/enable',
  requireAuth,
  requireNewPassword,
  validate(enableTwoFactorRequestSchema),
  async (req, res) => {
    const { code } = req.body as { code: string };
    const body: RecoveryCodes = {
      recoveryCodes: await twoFactorService.enable(req.auth!.userId, code),
    };
    // The access token still says "must set up two-factor login": the page gets a fresh
    // one with POST /auth/refresh.
    res.status(200).json(body);
  },
);

authRouter.post(
  '/auth/two-factor/disable',
  requireAuth,
  requirePasswordChanged,
  validate(passwordAndCodeRequestSchema),
  async (req, res) => {
    const { password, code } = req.body as PasswordAndCodeRequest;
    await twoFactorService.disable(req.auth!.userId, password, code);
    res.status(204).end();
  },
);

authRouter.post(
  '/auth/two-factor/recovery-codes',
  requireAuth,
  requirePasswordChanged,
  validate(passwordAndCodeRequestSchema),
  async (req, res) => {
    const { password, code } = req.body as PasswordAndCodeRequest;
    const body: RecoveryCodes = {
      recoveryCodes: await twoFactorService.renewRecoveryCodes(req.auth!.userId, password, code),
    };
    res.status(200).json(body);
  },
);
