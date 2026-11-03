// Business rules for authentication (ADR-006, ADR-007). Routes only translate HTTP
// in and out; every decision about whether a login, refresh or password change is
// allowed lives here, so it can be tested without going through HTTP.
import type { PublicUser } from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { ConflictError, HttpError } from '../../lib/errors.ts';
import { logger } from '../../lib/logger.ts';
import { hashDummyPassword, hashPassword, verifyPassword } from '../../lib/password.ts';
import {
  createAccessToken,
  issueRefreshToken,
  revokeAllTokensForUser,
  revokeTokenFamily,
  rotateRefreshToken,
} from '../../lib/tokens.ts';
import type { User } from '../../generated/prisma/client.ts';

/** Never says which part was wrong, so a login attempt can't be used to find out
 * which email addresses have accounts. */
function incorrectCredentials(): HttpError {
  return new HttpError(401, 'UNAUTHENTICATED', 'Email or password is incorrect.');
}

function sessionExpired(): HttpError {
  return new HttpError(401, 'UNAUTHENTICATED', 'Your session has expired. Please log in again.');
}

/** The fields of a user that may be sent to the browser (never the password hash). */
export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
  };
}

export type AuthResult = {
  accessToken: string;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
  user: PublicUser;
};

/**
 * Checks email and password and starts a new login (a new refresh-token family).
 * Every failure throws the same error, with roughly the same timing, so a caller
 * can't tell an unknown email from a wrong password (docs/architecture.md §12).
 */
export async function login(email: string, password: string): Promise<AuthResult> {
  const user = await prisma.user.findUnique({ where: { email } });

  if (!user || !user.isActive) {
    // Hash a throwaway password anyway, so this path takes about as long as a real check.
    hashDummyPassword();
    throw incorrectCredentials();
  }

  if (!verifyPassword(password, user.passwordHash)) {
    throw incorrectCredentials();
  }

  const [accessToken, refreshToken] = await Promise.all([
    createAccessToken(user),
    issueRefreshToken(user.id),
  ]);

  return {
    accessToken,
    refreshToken: refreshToken.token,
    refreshTokenExpiresAt: refreshToken.expiresAt,
    user: toPublicUser(user),
  };
}

/**
 * Exchanges a refresh token for a new access token and a rotated refresh token.
 * A reused token means the previous one was likely stolen: the library already
 * revoked that whole login, so this only has to log it and refuse.
 */
export async function refresh(presentedToken: string): Promise<AuthResult> {
  const result = await rotateRefreshToken(presentedToken);

  if (result.status === 'invalid') {
    throw sessionExpired();
  }
  if (result.status === 'reused') {
    logger.warn('refresh token reuse detected, family revoked', { userId: result.userId });
    throw sessionExpired();
  }

  const user = await prisma.user.findUnique({ where: { id: result.userId } });
  if (!user || !user.isActive) {
    throw sessionExpired();
  }

  const accessToken = await createAccessToken(user);

  return {
    accessToken,
    refreshToken: result.token,
    refreshTokenExpiresAt: result.expiresAt,
    user: toPublicUser(user),
  };
}

/** Ends the login this refresh token belongs to. An unknown token is simply ignored. */
export async function logout(presentedToken: string): Promise<void> {
  await revokeTokenFamily(presentedToken);
}

/**
 * Sets a new password after checking the current one.
 *
 * Every refresh token of this user is revoked, including the caller's own, and the
 * caller immediately gets a brand-new one. Anything that existed before the password
 * change therefore stops working, while the person changing their password stays
 * logged in on the device they are using.
 */
export async function changePassword(
  userId: number,
  currentPassword: string,
  newPassword: string,
): Promise<AuthResult> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) {
    throw sessionExpired();
  }

  if (!verifyPassword(currentPassword, user.passwordHash)) {
    throw new HttpError(401, 'UNAUTHENTICATED', 'Your current password is incorrect.');
  }

  if (verifyPassword(newPassword, user.passwordHash)) {
    throw new ConflictError('The new password must be different from the current one.');
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: hashPassword(newPassword), mustChangePassword: false },
  });

  await revokeAllTokensForUser(userId);

  const [accessToken, refreshToken] = await Promise.all([
    createAccessToken(updated),
    issueRefreshToken(userId),
  ]);

  return {
    accessToken,
    refreshToken: refreshToken.token,
    refreshTokenExpiresAt: refreshToken.expiresAt,
    user: toPublicUser(updated),
  };
}
