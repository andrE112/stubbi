// Integration tests for /api/auth/* (ADR-006, docs/architecture.md §11 "integration
// tests"): the real app on a random port, called with fetch against the test
// database. Each test creates its own user with a unique email and the suite deletes
// every user it created, so repeated runs pass.
import { createHash, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { apiErrorSchema, authResponseSchema, publicUserSchema, type Role } from '@stubbi/shared';
import { createApp } from '../../app.ts';
import { config } from '../../config.ts';
import { prisma } from '../../db.ts';
import { hashPassword } from '../../lib/password.ts';
import { HttpError } from '../../lib/errors.ts';
import { requirePasswordChanged } from '../../middleware/require-auth.ts';

const REFRESH_COOKIE_NAME = 'stubbi_refresh';
const DEFAULT_PASSWORD = 'TestPass123!';

let baseUrl: string;
let server: Server;
const createdUserIds: number[] = [];

beforeAll(() => {
  server = createApp().listen(0);
  const address = server.address() as AddressInfo;
  baseUrl = `http://localhost:${address.port}`;
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
});

type TestUserOptions = {
  role?: Role;
  mustChangePassword?: boolean;
  isActive?: boolean;
  password?: string;
};

/** Inserts a user directly through Prisma, bypassing the API (there's no signup endpoint). */
async function createTestUser(options: TestUserOptions = {}) {
  const email = `auth-test-${randomUUID()}@stubbi.local`;
  const password = options.password ?? DEFAULT_PASSWORD;

  const user = await prisma.user.create({
    data: {
      email,
      fullName: 'Auth Test User',
      passwordHash: hashPassword(password),
      role: options.role ?? 'REQUESTER',
      mustChangePassword: options.mustChangePassword ?? false,
      isActive: options.isActive ?? true,
    },
  });
  createdUserIds.push(user.id);

  return { id: user.id, email, password };
}

function login(email: string, password: string) {
  return fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
}

/** Pulls the `name=value` pair out of a Set-Cookie response header, dropping the
 * HttpOnly/Path/... attributes, so it can be sent back as a plain Cookie header. */
function getCookiePair(res: Response, name: string): string | undefined {
  return res.headers
    .getSetCookie()
    .find((header) => header.startsWith(`${name}=`))
    ?.split(';')[0];
}

// Matches tokens.ts's own hashing exactly, so a test can reach into the RefreshToken
// table the same way the library does, without tokens.ts needing to export it.
function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

describe('POST /api/auth/login', () => {
  it('succeeds with correct credentials and sets the refresh cookie', async () => {
    const user = await createTestUser();

    const res = await login(user.email, user.password);
    expect(res.status).toBe(200);

    const body = authResponseSchema.parse(await res.json());
    expect(body.user.email).toBe(user.email);
    expect(body.accessToken.length).toBeGreaterThan(0);

    const cookiePair = getCookiePair(res, REFRESH_COOKIE_NAME);
    expect(cookiePair).toBeDefined();
    const setCookieHeader = res.headers
      .getSetCookie()
      .find((h) => h.startsWith(REFRESH_COOKIE_NAME));
    expect(setCookieHeader).toContain('HttpOnly');
    expect(setCookieHeader).toContain('Path=/api/auth');
    expect(setCookieHeader).toContain('SameSite=Strict');
  });

  it('fails with 401 for a wrong password, and an unknown email gets the same message', async () => {
    const user = await createTestUser();

    const wrongPassword = await login(user.email, 'not-the-right-password');
    expect(wrongPassword.status).toBe(401);
    const wrongPasswordBody = apiErrorSchema.parse(await wrongPassword.json());
    expect(wrongPasswordBody.error.code).toBe('UNAUTHENTICATED');
    expect(wrongPasswordBody.error.message).toBe('Email or password is incorrect.');

    const unknownEmail = await login(`nobody-${randomUUID()}@stubbi.local`, 'whatever123!');
    expect(unknownEmail.status).toBe(401);
    const unknownEmailBody = apiErrorSchema.parse(await unknownEmail.json());
    expect(unknownEmailBody.error.message).toBe(wrongPasswordBody.error.message);
  });

  it('fails for a deactivated user with the same message as a wrong password', async () => {
    const user = await createTestUser({ isActive: false });

    const res = await login(user.email, user.password);
    expect(res.status).toBe(401);
    const body = apiErrorSchema.parse(await res.json());
    expect(body.error.message).toBe('Email or password is incorrect.');
  });
});

describe('GET /api/auth/me', () => {
  it('returns 401 without a token', async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`);
    expect(res.status).toBe(401);
    expect(apiErrorSchema.parse(await res.json()).error.code).toBe('UNAUTHENTICATED');
  });

  it('returns the current user for a valid token', async () => {
    const user = await createTestUser();
    const loginRes = await login(user.email, user.password);
    const { accessToken } = authResponseSchema.parse(await loginRes.json());

    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(res.status).toBe(200);

    const body = publicUserSchema.parse(await res.json());
    expect(body.email).toBe(user.email);
  });

  it('returns 401 for a token belonging to a since-deactivated user', async () => {
    const user = await createTestUser();
    const loginRes = await login(user.email, user.password);
    const { accessToken } = authResponseSchema.parse(await loginRes.json());

    await prisma.user.update({ where: { id: user.id }, data: { isActive: false } });

    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/refresh', () => {
  it('returns 401 without a refresh cookie', async () => {
    const res = await fetch(`${baseUrl}/api/auth/refresh`, { method: 'POST' });
    expect(res.status).toBe(401);
  });

  it('rotates the refresh cookie and returns a new access token', async () => {
    const user = await createTestUser();
    const loginRes = await login(user.email, user.password);
    const originalCookie = getCookiePair(loginRes, REFRESH_COOKIE_NAME)!;

    const res = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: originalCookie },
    });
    expect(res.status).toBe(200);

    const body = authResponseSchema.parse(await res.json());
    expect(body.accessToken.length).toBeGreaterThan(0);

    const rotatedCookie = getCookiePair(res, REFRESH_COOKIE_NAME);
    expect(rotatedCookie).toBeDefined();
    expect(rotatedCookie).not.toBe(originalCookie);
  });

  it('returns 401 when a refresh token is reused after its grace period', async () => {
    const user = await createTestUser();
    const loginRes = await login(user.email, user.password);
    const originalCookie = getCookiePair(loginRes, REFRESH_COOKIE_NAME)!;
    const originalToken = originalCookie.split('=')[1]!;

    const firstRefresh = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: originalCookie },
    });
    expect(firstRefresh.status).toBe(200);
    const rotatedCookie = getCookiePair(firstRefresh, REFRESH_COOKIE_NAME)!;

    // Back-date the original token's `usedAt` past the 10-second race-tolerance
    // window (ADR-006), so presenting it again counts as theft, not two tabs
    // refreshing at the same moment.
    await prisma.refreshToken.update({
      where: { tokenHash: hashRefreshToken(originalToken) },
      data: { usedAt: new Date(Date.now() - 20_000) },
    });

    const reused = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: originalCookie },
    });
    expect(reused.status).toBe(401);

    // Reuse revokes the whole family, so even the token from the legitimate
    // rotation above no longer works.
    const afterReuse = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: rotatedCookie },
    });
    expect(afterReuse.status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('revokes the refresh token and clears the cookie', async () => {
    const user = await createTestUser();
    const loginRes = await login(user.email, user.password);
    const cookie = getCookiePair(loginRes, REFRESH_COOKIE_NAME)!;

    const res = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(204);
    const clearedCookie = res.headers.getSetCookie().find((h) => h.startsWith(REFRESH_COOKIE_NAME));
    expect(clearedCookie).toMatch(/Max-Age=0|Expires=/i);

    const refreshAfterLogout = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(refreshAfterLogout.status).toBe(401);
  });

  it('ignores a missing or unknown token instead of failing', async () => {
    const res = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST' });
    expect(res.status).toBe(204);
  });
});

describe('POST /api/auth/password', () => {
  it('requires authentication', async () => {
    const res = await fetch(`${baseUrl}/api/auth/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'x', newPassword: 'NewPass123!' }),
    });
    expect(res.status).toBe(401);
  });

  it('changes the password, clears mustChangePassword, and retires the old password', async () => {
    const user = await createTestUser({ mustChangePassword: true });
    const loginRes = await login(user.email, user.password);
    const { accessToken } = authResponseSchema.parse(await loginRes.json());

    // The forced-password-change exemption: /auth/me must still work beforehand.
    const meBeforeChange = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(meBeforeChange.status).toBe(200);

    const newPassword = 'BrandNewPass456!';
    const changeRes = await fetch(`${baseUrl}/api/auth/password`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: user.password, newPassword }),
    });
    expect(changeRes.status).toBe(200);
    const changeBody = authResponseSchema.parse(await changeRes.json());
    expect(changeBody.user.mustChangePassword).toBe(false);

    const loginWithOldPassword = await login(user.email, user.password);
    expect(loginWithOldPassword.status).toBe(401);

    const loginWithNewPassword = await login(user.email, newPassword);
    expect(loginWithNewPassword.status).toBe(200);
  });

  it('rejects the wrong current password with 401', async () => {
    const user = await createTestUser();
    const loginRes = await login(user.email, user.password);
    const { accessToken } = authResponseSchema.parse(await loginRes.json());

    const res = await fetch(`${baseUrl}/api/auth/password`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'totally-wrong', newPassword: 'AnotherPass789!' }),
    });
    expect(res.status).toBe(401);
  });

  it('rejects a new password equal to the current one with 409', async () => {
    const user = await createTestUser();
    const loginRes = await login(user.email, user.password);
    const { accessToken } = authResponseSchema.parse(await loginRes.json());

    const res = await fetch(`${baseUrl}/api/auth/password`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: user.password, newPassword: user.password }),
    });
    expect(res.status).toBe(409);
    expect(apiErrorSchema.parse(await res.json()).error.code).toBe('CONFLICT');
  });
});

// requirePasswordChanged is exempted from every route in this module (me, password,
// logout), so there is no protected endpoint here left to call that would return
// PASSWORD_CHANGE_REQUIRED over HTTP. It's exercised directly instead.
describe('requirePasswordChanged', () => {
  it('blocks a user who must still change their password', () => {
    const req = {
      auth: { userId: 1, role: 'REQUESTER', mustChangePassword: true },
    } as unknown as ExpressRequest;
    const next = vi.fn();

    expect(() => requirePasswordChanged(req, {} as ExpressResponse, next)).toThrow(HttpError);
    expect(next).not.toHaveBeenCalled();
  });

  it('lets a user who already changed their password continue', () => {
    const req = {
      auth: { userId: 1, role: 'REQUESTER', mustChangePassword: false },
    } as unknown as ExpressRequest;
    const next = vi.fn();

    requirePasswordChanged(req, {} as ExpressResponse, next);
    expect(next).toHaveBeenCalledOnce();
  });
});

// The limiters are switched off while tests run, because every request here comes from
// the same address and would share one counter. This test turns them on for itself.
describe('login rate limiting', () => {
  beforeAll(() => {
    process.env.ENABLE_RATE_LIMIT = 'true';
  });

  afterAll(() => {
    delete process.env.ENABLE_RATE_LIMIT;
  });

  it('answers 429 after too many failed attempts', async () => {
    const user = await createTestUser();

    let status = 0;
    let body: unknown;
    // The limit is 10 per window; a couple of extra attempts prove it stops there.
    for (let attempt = 0; attempt < 12 && status !== 429; attempt += 1) {
      const res = await login(user.email, 'Wrong!Password1');
      status = res.status;
      body = await res.json();
    }

    expect(status).toBe(429);
    expect(apiErrorSchema.parse(body).error.code).toBe('TOO_MANY_REQUESTS');
  });

  // The backend stands behind one proxy (nginx, or Vite in development), which reports the
  // browser's address in X-Forwarded-For. Here the test plays that proxy, so each test
  // has addresses of its own and the limit reached above doesn't get in the way.
  function loginFrom(address: string, email: string, password: string) {
    return fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': address },
      body: JSON.stringify({ email, password }),
    });
  }

  it('counts only failed logins, so people who log in correctly never lock anyone out', async () => {
    const user = await createTestUser();

    // More successful logins than the limit allows failed ones...
    for (let attempt = 0; attempt < 12; attempt += 1) {
      expect((await loginFrom('203.0.113.1', user.email, user.password)).status).toBe(200);
    }
    // ...and a mistake afterwards is still just a wrong password.
    expect((await loginFrom('203.0.113.1', user.email, 'Wrong!Password1')).status).toBe(401);
  });

  it('counts per address behind the proxy, not one counter for everybody', async () => {
    // Unknown emails, each different, so only the per-address limit can be reached.
    let status = 0;
    for (let attempt = 0; attempt < 12 && status !== 429; attempt += 1) {
      status = (await loginFrom('203.0.113.2', `nobody-${attempt}@stubbi.local`, 'Wrong!1a'))
        .status;
    }
    expect(status).toBe(429);

    // Someone else, at another address, is not affected.
    expect((await loginFrom('203.0.113.3', 'nobody-else@stubbi.local', 'Wrong!1a')).status).toBe(
      401,
    );
  });
});

// The refresh cookie is sent by the browser automatically, so /api/auth also checks
// where a state-changing request claims to come from (ADR-006 "CSRF").
describe('cross-origin protection on /api/auth', () => {
  it('rejects a request from another site', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' },
      body: JSON.stringify({ email: 'someone@stubbi.local', password: 'Whatever1!' }),
    });

    expect(res.status).toBe(403);
    expect(apiErrorSchema.parse(await res.json()).error.code).toBe('FORBIDDEN');
  });

  it('allows a request from the app itself', async () => {
    const user = await createTestUser();
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: config.appOrigin },
      body: JSON.stringify({ email: user.email, password: user.password }),
    });

    expect(res.status).toBe(200);
  });
});

// Changing a password must end every login that existed before it, including the
// caller's own, which immediately gets a replacement.
describe('refresh tokens after a password change', () => {
  it('revokes the old refresh token and issues a new one', async () => {
    const user = await createTestUser();
    const loginRes = await login(user.email, user.password);
    const oldCookie = getCookiePair(loginRes, REFRESH_COOKIE_NAME)!;
    const { accessToken } = authResponseSchema.parse(await loginRes.json());

    const changeRes = await fetch(`${baseUrl}/api/auth/password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        Cookie: oldCookie,
      },
      body: JSON.stringify({ currentPassword: user.password, newPassword: 'Brand!New9' }),
    });
    expect(changeRes.status).toBe(200);

    const newCookie = getCookiePair(changeRes, REFRESH_COOKIE_NAME)!;
    expect(newCookie).not.toBe(oldCookie);

    const withOld = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: oldCookie },
    });
    expect(withOld.status).toBe(401);

    const withNew = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: newCookie },
    });
    expect(withNew.status).toBe(200);
  });
});
