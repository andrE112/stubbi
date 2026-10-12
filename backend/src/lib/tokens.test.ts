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
  const user = { id: 1, role: 'SUPPORT' as const, mustChangePassword: false };

  it('verifies a freshly created token and returns its claims', async () => {
    const token = await createAccessToken(user);
    const claims = await verifyAccessToken(token);

    expect(claims).toEqual({
      userId: user.id,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    });
  });

  it('rejects a tampered token', async () => {
    const token = await createAccessToken(user);
    // Flip the last character of the signature: still well-formed, no longer valid.
    const tampered = token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a');

    expect(await verifyAccessToken(tampered)).toBeNull();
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
