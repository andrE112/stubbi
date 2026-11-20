// Two-factor login (ADR-010): turning it on and off, recovery codes, the code step of
// the login, and an admin's reset for a lost phone. The codes themselves come from
// lib/totp.ts, the secrets are encrypted with lib/secret-box.ts.
//
// Rules worth knowing:
//   - Support and Admin must use it; requesters may (twoFactorRequiredFor in shared/).
//   - No code works twice: a TOTP code's step is stored (totpLastStep), a recovery code
//     is marked as used. Both are claimed with a conditional update, so even two requests
//     at the same moment can't use the same code.
//   - Turning it off and making new recovery codes need the password and a current code.
import { createHash, randomBytes } from 'node:crypto';
import { RECOVERY_CODE_COUNT, twoFactorRequiredFor } from '@stubbi/shared';
import type { TwoFactorSetup, TwoFactorStatus } from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { recordAudit } from '../../lib/audit.ts';
import {
  ConflictError,
  ForbiddenError,
  HttpError,
  NotFoundError,
  ValidationError,
} from '../../lib/errors.ts';
import { verifyPassword } from '../../lib/password.ts';
import { decryptSecret, encryptSecret } from '../../lib/secret-box.ts';
import { revokeAllTokensForUser } from '../../lib/tokens.ts';
import { base32Encode, generateTotpSecret, matchingStep, otpauthUri } from '../../lib/totp.ts';
import type { User } from '../../generated/prisma/client.ts';

/** How long the code step may take after a correct password. */
const CHALLENGE_MINUTES = 5;
/** Wrong codes per challenge; then the password must be entered again. */
const MAX_CODE_ATTEMPTS = 5;

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('base64url');
}

function sessionExpired(): HttpError {
  return new HttpError(401, 'UNAUTHENTICATED', 'Your session has expired. Please log in again.');
}

/** A wrong password or code is a mistake in a form field, not a lost session. */
function fieldError(path: 'password' | 'code', message: string): ValidationError {
  return new ValidationError('The request contains invalid fields.', [{ path, message }]);
}

async function loadUser(userId: number): Promise<User> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw sessionExpired();
  return user;
}

function checkPassword(user: User, password: string): void {
  if (!verifyPassword(password, user.passwordHash)) {
    throw fieldError('password', 'Your password is not right.');
  }
}

// ---------------------------------------------------------------------------
// Recovery codes
// ---------------------------------------------------------------------------

/** "ABCDE-FGHIJ": 10 Base32 characters (50 random bits), split in two to read them. */
function newRecoveryCode(): string {
  const code = base32Encode(randomBytes(7)).slice(0, 10);
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

/** The form a code is compared in: upper case, no dashes or spaces (as the schema leaves it). */
function hashRecoveryCode(code: string): string {
  return sha256(code.replace(/[\s-]/g, '').toUpperCase());
}

/** Replaces this user's recovery codes with new ones and returns them (shown once). */
async function replaceRecoveryCodes(userId: number): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
  await prisma.$transaction([
    prisma.recoveryCode.deleteMany({ where: { userId } }),
    prisma.recoveryCode.createMany({
      data: codes.map((code) => ({ userId, codeHash: hashRecoveryCode(code) })),
    }),
  ]);
  return codes;
}

/**
 * Checks a code and, if it is right, uses it up: a TOTP code's step is stored, a recovery
 * code is marked as used. Returns what kind of code it was, or null.
 */
async function useCode(user: User, code: string): Promise<'app' | 'recovery' | null> {
  if (user.totpSecret === null || user.totpEnabledAt === null) return null;

  if (/^\d{6}$/.test(code)) {
    const step = matchingStep(decryptSecret(user.totpSecret), code, new Date(), user.totpLastStep);
    if (step === null) return null;
    // Only if no later (or the same) step was used in the meantime.
    const { count } = await prisma.user.updateMany({
      where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
      data: { totpLastStep: step },
    });
    return count === 1 ? 'app' : null;
  }

  const { count } = await prisma.recoveryCode.updateMany({
    where: { userId: user.id, codeHash: hashRecoveryCode(code), usedAt: null },
    data: { usedAt: new Date() },
  });
  if (count === 0) return null;
  await recordAudit({
    actorId: user.id,
    action: 'RECOVERY_CODE_USED',
    entityType: 'User',
    entityId: user.id,
  });
  return 'recovery';
}

// ---------------------------------------------------------------------------
// The code step of the login
// ---------------------------------------------------------------------------

/** After a correct password: a random value for the cookie; only its hash is stored. */
export async function startLoginChallenge(
  userId: number,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + CHALLENGE_MINUTES * 60 * 1000);
  // Old challenges nobody finished are of no use to anyone: tidy them up on the way.
  await prisma.loginChallenge.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.loginChallenge.create({ data: { tokenHash: sha256(token), userId, expiresAt } });
  return { token, expiresAt };
}

/**
 * The code for a challenge. Right: the challenge is used up and the user returned, to be
 * signed in. Wrong: a field error with the tries left. Too many wrong codes, a challenge
 * that ran out, or none at all: 401, and the login starts again with the password.
 */
export async function finishLoginChallenge(
  challengeToken: string | undefined,
  code: string,
): Promise<User> {
  const startAgain = (message: string) => new HttpError(401, 'UNAUTHENTICATED', message);
  const expired = 'Your login has expired. Please enter your email and password again.';
  if (!challengeToken) throw startAgain(expired);

  const challenge = await prisma.loginChallenge.findUnique({
    where: { tokenHash: sha256(challengeToken) },
    include: { user: true },
  });
  const user = challenge?.user;
  if (
    !challenge ||
    !user ||
    challenge.expiresAt < new Date() ||
    !user.isActive ||
    !user.totpEnabledAt
  ) {
    if (challenge) await prisma.loginChallenge.deleteMany({ where: { id: challenge.id } });
    throw startAgain(expired);
  }

  // The try is counted before the code is checked, and only while tries are left, so
  // even many requests at once get no more than MAX_CODE_ATTEMPTS guesses.
  const { count } = await prisma.loginChallenge.updateMany({
    where: { id: challenge.id, attempts: { lt: MAX_CODE_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  const tooMany = 'Too many wrong codes. Please enter your email and password again.';
  if (count === 0) {
    await prisma.loginChallenge.deleteMany({ where: { id: challenge.id } });
    throw startAgain(tooMany);
  }

  if ((await useCode(user, code)) === null) {
    const left = MAX_CODE_ATTEMPTS - (challenge.attempts + 1);
    if (left <= 0) {
      await prisma.loginChallenge.deleteMany({ where: { id: challenge.id } });
      throw startAgain(tooMany);
    }
    throw fieldError(
      'code',
      `That code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.`,
    );
  }

  await prisma.loginChallenge.deleteMany({ where: { id: challenge.id } });
  return user;
}

// ---------------------------------------------------------------------------
// The person's own settings
// ---------------------------------------------------------------------------

export async function getStatus(userId: number): Promise<TwoFactorStatus> {
  const user = await loadUser(userId);
  const enabled = user.totpEnabledAt !== null;
  const recoveryCodesLeft = enabled
    ? await prisma.recoveryCode.count({ where: { userId, usedAt: null } })
    : 0;
  return {
    enabled,
    required: twoFactorRequiredFor(user.role),
    enabledAt: user.totpEnabledAt?.toISOString() ?? null,
    recoveryCodesLeft,
  };
}

/**
 * Starts the setup: a new secret, stored encrypted but not active yet. Starting again
 * replaces it, so a failed scan never gets in the way.
 */
export async function beginSetup(userId: number, password: string): Promise<TwoFactorSetup> {
  const user = await loadUser(userId);
  if (user.totpEnabledAt !== null) throw new ConflictError('Two-factor login is already on.');
  checkPassword(user, password);

  const secret = generateTotpSecret();
  await prisma.user.update({
    where: { id: userId },
    data: { totpSecret: encryptSecret(secret), totpLastStep: null },
  });
  return { secret, otpauthUri: otpauthUri(secret, user.email) };
}

/**
 * The first code from the app proves the setup works: two-factor login is on from now,
 * and the recovery codes are made (returned once).
 */
export async function enable(userId: number, code: string): Promise<string[]> {
  const user = await loadUser(userId);
  if (user.totpEnabledAt !== null) throw new ConflictError('Two-factor login is already on.');
  if (user.totpSecret === null) throw new ConflictError('Start the setup first.');

  const step = matchingStep(decryptSecret(user.totpSecret), code, new Date(), null);
  if (step === null) {
    throw fieldError(
      'code',
      'That code is not right. Type the code your app shows now, or check the time on your phone.',
    );
  }

  // Only if it is still off: a second request at the same moment changes nothing.
  const { count } = await prisma.user.updateMany({
    where: { id: userId, totpEnabledAt: null },
    data: { totpEnabledAt: new Date(), totpLastStep: step },
  });
  if (count === 0) throw new ConflictError('Two-factor login is already on.');

  const codes = await replaceRecoveryCodes(userId);
  await recordAudit({
    actorId: userId,
    action: 'TWO_FACTOR_ENABLED',
    entityType: 'User',
    entityId: userId,
  });
  return codes;
}

/** Turns it off, after the password and a current code. Requesters only. */
export async function disable(userId: number, password: string, code: string): Promise<void> {
  const user = await loadUser(userId);
  if (twoFactorRequiredFor(user.role)) {
    throw new ForbiddenError('Support and Admin accounts must keep two-factor login.');
  }
  if (user.totpEnabledAt === null) throw new ConflictError('Two-factor login is not on.');
  checkPassword(user, password);
  if ((await useCode(user, code)) === null) throw fieldError('code', 'That code is not right.');

  await clearTwoFactor(userId);
  await recordAudit({
    actorId: userId,
    action: 'TWO_FACTOR_DISABLED',
    entityType: 'User',
    entityId: userId,
  });
}

/** New recovery codes (the old ones stop working), after the password and a current code. */
export async function renewRecoveryCodes(
  userId: number,
  password: string,
  code: string,
): Promise<string[]> {
  const user = await loadUser(userId);
  if (user.totpEnabledAt === null) throw new ConflictError('Two-factor login is not on.');
  checkPassword(user, password);
  if ((await useCode(user, code)) === null) throw fieldError('code', 'That code is not right.');

  const codes = await replaceRecoveryCodes(userId);
  await recordAudit({
    actorId: userId,
    action: 'RECOVERY_CODES_RENEWED',
    entityType: 'User',
    entityId: userId,
  });
  return codes;
}

/** Everything two-factor about this person goes: secret, recovery codes, open challenges. */
async function clearTwoFactor(userId: number): Promise<void> {
  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null },
    }),
    prisma.recoveryCode.deleteMany({ where: { userId } }),
    prisma.loginChallenge.deleteMany({ where: { userId } }),
  ]);
}

// ---------------------------------------------------------------------------
// An admin's reset (lost phone)
// ---------------------------------------------------------------------------

/**
 * Switches another person's two-factor login off, e.g. after a lost phone without
 * recovery codes. They are signed out everywhere; Support and Admin set it up again at
 * their next login. Never one's own: another admin must do that.
 */
export async function resetByAdmin(actorId: number, userId: number): Promise<User> {
  if (actorId === userId) {
    throw new ForbiddenError("You can't reset your own two-factor login. Ask another admin.");
  }
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError('User not found.');
  if (user.totpEnabledAt === null && user.totpSecret === null) {
    throw new ConflictError('Two-factor login is not on for this account.');
  }

  await clearTwoFactor(userId);
  await revokeAllTokensForUser(userId);
  await recordAudit({ actorId, action: 'TWO_FACTOR_RESET', entityType: 'User', entityId: userId });
  return prisma.user.findUniqueOrThrow({ where: { id: userId } });
}
