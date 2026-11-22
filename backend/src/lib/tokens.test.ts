// Unit/integration tests for access and refresh tokens (ADR-006, docs/architecture.md
// §11). Refresh tokens are rows in the database, so these tests create their own user
// and clean up afterwards, same as the auth integration tests.
import { createHash, randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../db.ts';
import { config } from '../config.ts';
import { hashPassword } from './password.ts';
import {
  createAccessToken,
  issueRefreshToken,
  revokeTokenFamily,
  rotateRefreshToken,
  verifyAccessToken,
} from './tokens.ts';

let userId: number;
const email = `tokens-test-${randomUUID()}@stubbi.local`;

beforeAll(async () => {
  const user = await prisma.user.create({
    data: {
      email,
      fullName: 'Tokens Test',
      passwordHash: hashPassword('does-not-matter'),
      role: 'REQUESTER',
    },
  });
  userId = user.id;
});

afterAll(async () => {
  // Cascades to this user's refresh tokens (schema.prisma: onDelete: Cascade).
  await prisma.user.delete({ where: { id: userId } });
});

// Matches the hashing in tokens.ts exactly, so the test can reach into the database
// the same way the library does, without tokens.ts needing to export it.
function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

describe('access tokens', () => {
  const user = {
    id: 1,
    role: 'SUPPORT' as const,
    mustChangePassword: false,
    totpEnabledAt: new Date(),
  };

  it('verifies a freshly created token and returns its claims', async () => {
    const token = await createAccessToken(user);
    const claims = await verifyAccessToken(token);

    expect(claims).toEqual({
      userId: user.id,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
      mustSetUpTwoFactor: false,
      expiresAt: expect.any(Date),
    });
    // It runs out after the configured time (10 minutes unless set otherwise); the live
    // stream ends at that moment (ADR-009).
    const minutesLeft = (claims!.expiresAt.getTime() - Date.now()) / 60_000;
    expect(minutesLeft).toBeGreaterThan(config.accessTokenMinutes - 0.1);
    expect(minutesLeft).toBeLessThanOrEqual(config.accessTokenMinutes);
  });

  it('says when a Support or Admin account must still set up two-factor login', async () => {
    const without = await verifyAccessToken(
      await createAccessToken({ ...user, totpEnabledAt: null }),
    );
    expect(without?.mustSetUpTwoFactor).toBe(true);
    // A requester may do without it.
    const requester = { ...user, role: 'REQUESTER' as const, totpEnabledAt: null };
    expect((await verifyAccessToken(await createAccessToken(requester)))?.mustSetUpTwoFactor).toBe(
      false,
    );
  });

  it('rejects a token whose claims were edited after signing', async () => {
    const token = await createAccessToken(user);
    const [header, payload, signature] = token.split('.');

    // Someone tries to promote themselves by rewriting the role in the token.
    const claims = JSON.parse(Buffer.from(payload!, 'base64url').toString('utf8'));
    claims.role = 'ADMIN';
    const forged = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');

    expect(await verifyAccessToken(`${header}.${forged}.${signature}`)).toBeNull();
  });

  it('rejects a token with a damaged signature', async () => {
    const token = await createAccessToken(user);
    const [header, payload, signature] = token.split('.');

    // Change a character in the middle of the signature, which always alters a whole
    // byte. (Changing the last character would not: it carries spare bits that
    // several characters encode the same way.)
    const middle = Math.floor(signature!.length / 2);
    const swapped = signature![middle] === 'a' ? 'b' : 'a';
    const damaged = signature!.slice(0, middle) + swapped + signature!.slice(middle + 1);

    expect(await verifyAccessToken(`${header}.${payload}.${damaged}`)).toBeNull();
  });

  it('rejects an expired token', async () => {
    // Signed the same way createAccessToken does, but with an expiry in the past.
    const secretKey = new TextEncoder().encode(config.jwtSecret);
    const expired = await new SignJWT({
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(String(user.id))
      .setIssuedAt()
      .setIssuer('stubbi')
      .setAudience('stubbi-web')
      .setExpirationTime('-1m')
      .sign(secretKey);

    expect(await verifyAccessToken(expired)).toBeNull();
  });
});

describe('refresh token rotation', () => {
  it('rotation returns a new, different token in the same family', async () => {
    const issued = await issueRefreshToken(userId);
    const rotated = await rotateRefreshToken(issued.token);

    expect(rotated.status).toBe('ok');
    if (rotated.status !== 'ok') throw new Error('unreachable');
    expect(rotated.token).not.toBe(issued.token);
  });

  it('reusing an already-used token revokes the whole family', async () => {
    const issued = await issueRefreshToken(userId);
    const firstRotation = await rotateRefreshToken(issued.token);
    expect(firstRotation.status).toBe('ok');
    if (firstRotation.status !== 'ok') throw new Error('unreachable');

    // Back-date `usedAt` past the 10-second race-tolerance window, so presenting the
    // original token again is treated as theft, not two tabs refreshing at once.
    await prisma.refreshToken.update({
      where: { tokenHash: hashRefreshToken(issued.token) },
      data: { usedAt: new Date(Date.now() - 20_000) },
    });

    const reuse = await rotateRefreshToken(issued.token);
    expect(reuse).toEqual({ status: 'reused', userId });

    // The token issued by the first (legitimate) rotation is now revoked too.
    const afterRevocation = await rotateRefreshToken(firstRotation.token);
    expect(afterRevocation).toEqual({ status: 'invalid' });
  });

  it('a revoked token cannot be rotated', async () => {
    const issued = await issueRefreshToken(userId);
    await revokeTokenFamily(issued.token);

    expect(await rotateRefreshToken(issued.token)).toEqual({ status: 'invalid' });
  });

  it('an unknown token is invalid', async () => {
    expect(await rotateRefreshToken('this-token-was-never-issued')).toEqual({ status: 'invalid' });
  });
});

// Regression tests: the grace window must be measured from the FIRST exchange.
// If every replay moved `usedAt` forward, someone holding a stolen token could keep
// replaying it just inside the window and reuse detection would never fire.
describe('refresh token reuse window', () => {
  it('keeps the first-use time when a token is replayed inside the grace window', async () => {
    const first = await issueRefreshToken(userId);

    expect((await rotateRefreshToken(first.token)).status).toBe('ok');
    const afterFirstUse = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(first.token) },
    });

    // A second presentation inside the window counts as a race (two browser tabs).
    expect((await rotateRefreshToken(first.token)).status).toBe('ok');
    const afterReplay = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(first.token) },
    });

    expect(afterReplay?.usedAt?.getTime()).toBe(afterFirstUse?.usedAt?.getTime());
  });

  it('detects a replay once the window has passed, and revokes the whole family', async () => {
    const first = await issueRefreshToken(userId);
    await rotateRefreshToken(first.token);

    // Pretend the first exchange happened a minute ago.
    const used = await prisma.refreshToken.update({
      where: { tokenHash: hashRefreshToken(first.token) },
      data: { usedAt: new Date(Date.now() - 60_000) },
    });

    expect((await rotateRefreshToken(first.token)).status).toBe('reused');

    const family = await prisma.refreshToken.findMany({ where: { familyId: used.familyId } });
    expect(family.length).toBeGreaterThan(1);
    expect(family.every((row) => row.revokedAt !== null)).toBe(true);
  });
});
