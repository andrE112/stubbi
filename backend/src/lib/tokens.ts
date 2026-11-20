// Access tokens (JWT) and refresh tokens (ADR-006).
//
// Access token:  short-lived, signed, checked without touching the database.
// Refresh token: a long random string. Only its SHA-256 hash is stored. Every use
//                replaces it ("rotation"), and using an old one again means the
//                token was probably stolen, so the whole login is revoked.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { ROLES, twoFactorRequiredFor, type Role } from '@stubbi/shared';
import { config } from '../config.ts';
import { prisma } from '../db.ts';

const ISSUER = 'stubbi';
const AUDIENCE = 'stubbi-web';
const ALGORITHM = 'HS256';
const REFRESH_TOKEN_BYTES = 32;

/** Two tabs can refresh at the same moment; a repeat this soon is a race, not theft. */
const REUSE_GRACE_MS = 10_000;

const secretKey = new TextEncoder().encode(config.jwtSecret);

export type AccessTokenClaims = {
  userId: number;
  role: Role;
  mustChangePassword: boolean;
  /** A Support or Admin account that must set up two-factor login first (ADR-010). */
  mustSetUpTwoFactor: boolean;
  /** When the token stops being valid. The live stream ends then (ADR-009). */
  expiresAt: Date;
};

type TokenUser = {
  id: number;
  role: Role;
  mustChangePassword: boolean;
  totpEnabledAt: Date | null;
};

/** Signs a new access token for this user. */
export async function createAccessToken(user: TokenUser): Promise<string> {
  const mustSetUpTwoFactor = twoFactorRequiredFor(user.role) && user.totpEnabledAt === null;
  return new SignJWT({
    role: user.role,
    mustChangePassword: user.mustChangePassword,
    mustSetUpTwoFactor,
  })
    .setProtectedHeader({ alg: ALGORITHM })
    .setSubject(String(user.id))
    .setIssuedAt()
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setExpirationTime(`${config.accessTokenMinutes}m`)
    .sign(secretKey);
}

function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/**
 * Checks signature, expiry, issuer, audience and algorithm, and returns the claims.
 * Returns null for anything invalid, so callers never see a half-trusted token.
 */
export async function verifyAccessToken(token: string): Promise<AccessTokenClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: [ALGORITHM],
    });

    const userId = Number(payload.sub);
    if (!Number.isSafeInteger(userId) || userId <= 0) return null;
    if (!isRole(payload.role) || typeof payload.mustChangePassword !== 'boolean') return null;
    if (typeof payload.mustSetUpTwoFactor !== 'boolean') return null;
    // Every token we sign has an expiry (`exp`, in seconds); one without is not ours.
    if (typeof payload.exp !== 'number') return null;

    return {
      userId,
      role: payload.role,
      mustChangePassword: payload.mustChangePassword,
      mustSetUpTwoFactor: payload.mustSetUpTwoFactor,
      expiresAt: new Date(payload.exp * 1000),
    };
  } catch {
    // Expired, tampered with, wrong issuer: all of them mean "not logged in".
    return null;
  }
}

function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

export type IssuedRefreshToken = { token: string; expiresAt: Date };

/** Starts a new login: a fresh family with its own absolute expiry. */
export async function issueRefreshToken(userId: number): Promise<IssuedRefreshToken> {
  const token = randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
  const expiresAt = new Date(Date.now() + config.refreshTokenDays * 24 * 60 * 60 * 1000);

  await prisma.refreshToken.create({
    data: { userId, familyId: randomUUID(), tokenHash: hashRefreshToken(token), expiresAt },
  });

  return { token, expiresAt };
}

export type RotationResult =
  | { status: 'ok'; userId: number; token: string; expiresAt: Date }
  | { status: 'invalid' }
  | { status: 'reused'; userId: number };

/**
 * Exchanges a refresh token for a new one.
 *
 * - unknown, expired or revoked token  -> 'invalid'
 * - token already used earlier         -> 'reused', and the whole family is revoked
 * - otherwise                          -> 'ok' with the replacement token
 *
 * Rotation keeps the family's original expiry, so refreshing can't extend a login
 * forever: after `REFRESH_TOKEN_DAYS` the user logs in again.
 */
export async function rotateRefreshToken(presentedToken: string): Promise<RotationResult> {
  const tokenHash = hashRefreshToken(presentedToken);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.refreshToken.findUnique({ where: { tokenHash } });
    const now = new Date();

    if (!existing || existing.revokedAt || existing.expiresAt <= now) {
      return { status: 'invalid' as const };
    }

    if (existing.usedAt && now.getTime() - existing.usedAt.getTime() > REUSE_GRACE_MS) {
      // Someone is using a token that was already exchanged: treat the login as compromised.
      await tx.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      return { status: 'reused' as const, userId: existing.userId };
    }

    const token = randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
    // `usedAt` records the FIRST exchange and is never moved afterwards. If it were
    // rewritten on every presentation, replaying a stolen token just inside the grace
    // window would keep pushing the deadline forward and reuse would never be detected.
    // `updateMany ... usedAt: null` also makes two simultaneous rotations safe: only one
    // of them matches, the other falls through as a race inside the grace window.
    if (!existing.usedAt) {
      await tx.refreshToken.updateMany({
        where: { id: existing.id, usedAt: null },
        data: { usedAt: now },
      });
    }
    await tx.refreshToken.create({
      data: {
        userId: existing.userId,
        familyId: existing.familyId,
        tokenHash: hashRefreshToken(token),
        expiresAt: existing.expiresAt,
      },
    });

    return { status: 'ok' as const, userId: existing.userId, token, expiresAt: existing.expiresAt };
  });
}

/** Ends the login this token belongs to (logout). Unknown tokens are ignored. */
export async function revokeTokenFamily(presentedToken: string): Promise<void> {
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashRefreshToken(presentedToken) },
    select: { familyId: true },
  });
  if (!existing) return;

  await prisma.refreshToken.updateMany({
    where: { familyId: existing.familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/**
 * Ends every login of a user: used when an account is deactivated, its role changes,
 * or its password changes. Nothing is kept: a caller who should stay logged in (the
 * person changing their own password) is given a brand-new token afterwards.
 */
export async function revokeAllTokensForUser(userId: number): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** Housekeeping: drops rows that can no longer be used. Called by an hourly timer. */
export async function deleteExpiredRefreshTokens(): Promise<number> {
  const { count } = await prisma.refreshToken.deleteMany({
    where: { expiresAt: { lte: new Date() } },
  });
  return count;
}
