// Two-factor login (ADR-010) through the real API: the code step of the login, setting it
// up, recovery codes, turning it off, and an admin's reset.
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  apiErrorSchema,
  authResponseSchema,
  publicUserSchema,
  recoveryCodesSchema,
  twoFactorSetupSchema,
  twoFactorStatusSchema,
  userSchema,
} from '@stubbi/shared';
import { createApp } from '../../app.ts';
import { prisma } from '../../db.ts';
import { stepAt, totpCode } from '../../lib/totp.ts';
import { cleanUpTestData, createTestUser } from '../../test-helpers.ts';

const CHALLENGE_COOKIE = 'stubbi_login_challenge';
const REFRESH_COOKIE = 'stubbi_refresh';

let baseUrl: string;
let server: Server;

beforeAll(() => {
  server = createApp().listen(0);
  baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await cleanUpTestData();
});

type Call = { token?: string; cookie?: string; body?: unknown };

async function call(method: string, path: string, { token, cookie, body }: Call = {}) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { res, status: res.status, body: text ? JSON.parse(text) : undefined };
}

/** `name=value` from a Set-Cookie header, to send back as a Cookie header. */
function cookiePair(res: Response, name: string): string | undefined {
  return res.headers
    .getSetCookie()
    .find((header) => header.startsWith(`${name}=`))
    ?.split(';')[0];
}

/**
 * The next code an app would show that hasn't been used: one step after the last used one
 * if that is still within the allowed drift, otherwise the current one.
 */
async function freshCode(userId: number, secret: string): Promise<string> {
  const { totpLastStep } = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const now = stepAt(Date.now());
  const step = totpLastStep !== null && totpLastStep >= now ? totpLastStep + 1 : now;
  return totpCode(secret, step);
}

function expectError(result: { status: number; body: unknown }, status: number, code: string) {
  expect(result.status).toBe(status);
  expect(apiErrorSchema.parse(result.body).error.code).toBe(code);
}

/** Password step of the login; returns the challenge cookie. */
async function passwordStep(email: string, password: string): Promise<string> {
  const result = await call('POST', '/api/auth/login', { body: { email, password } });
  expect(result.status).toBe(200);
  expect(result.body).toEqual({ twoFactorRequired: true });
  const cookie = cookiePair(result.res, CHALLENGE_COOKIE);
  expect(cookie).toBeDefined();
  return cookie!;
}

describe('logging in with two-factor login on', () => {
  it('asks for the code after the password, and signs in only with a right code', async () => {
    const user = await createTestUser({ role: 'REQUESTER', twoFactor: true });

    const login = await call('POST', '/api/auth/login', {
      body: { email: user.email, password: user.password },
    });
    expect(login.body).toEqual({ twoFactorRequired: true });
    // No tokens yet: only the challenge, in a cookie the page can't read.
    expect(cookiePair(login.res, REFRESH_COOKIE)).toBeUndefined();
    const setCookie = login.res.headers.getSetCookie().find((h) => h.startsWith(CHALLENGE_COOKIE));
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Path=/api/auth');
    expect(setCookie).toContain('SameSite=Strict');
    const challenge = cookiePair(login.res, CHALLENGE_COOKIE)!;

    // A wrong code: told so, with the tries left.
    const wrong = await call('POST', '/api/auth/login/code', {
      cookie: challenge,
      body: {
        code: '000000' === (await freshCode(user.id, user.totpSecret!)) ? '111111' : '000000',
      },
    });
    expectError(wrong, 400, 'VALIDATION_ERROR');
    expect(JSON.stringify(wrong.body)).toContain('4 tries left');

    const right = await call('POST', '/api/auth/login/code', {
      cookie: challenge,
      body: { code: await freshCode(user.id, user.totpSecret!) },
    });
    expect(right.status).toBe(200);
    const auth = authResponseSchema.parse(right.body);
    expect(auth.user).toMatchObject({ email: user.email, twoFactorEnabled: true });
    expect(cookiePair(right.res, REFRESH_COOKIE)).toBeDefined();

    // The challenge is used up.
    expectError(
      await call('POST', '/api/auth/login/code', { cookie: challenge, body: { code: '123456' } }),
      401,
      'UNAUTHENTICATED',
    );
  });

  it('never accepts the same code twice', async () => {
    const user = await createTestUser({ role: 'REQUESTER', twoFactor: true });
    const code = await freshCode(user.id, user.totpSecret!);

    const first = await passwordStep(user.email, user.password);
    expect(
      (await call('POST', '/api/auth/login/code', { cookie: first, body: { code } })).status,
    ).toBe(200);

    const second = await passwordStep(user.email, user.password);
    expectError(
      await call('POST', '/api/auth/login/code', { cookie: second, body: { code } }),
      400,
      'VALIDATION_ERROR',
    );
  });

  it('starts over after five wrong codes, after 5 minutes, or without a challenge', async () => {
    const user = await createTestUser({ role: 'REQUESTER', twoFactor: true });
    const right = await freshCode(user.id, user.totpSecret!);
    const wrongCode = right === '000000' ? '111111' : '000000';

    const challenge = await passwordStep(user.email, user.password);
    for (let attempt = 1; attempt <= 4; attempt++) {
      expectError(
        await call('POST', '/api/auth/login/code', {
          cookie: challenge,
          body: { code: wrongCode },
        }),
        400,
        'VALIDATION_ERROR',
      );
    }
    const fifth = await call('POST', '/api/auth/login/code', {
      cookie: challenge,
      body: { code: wrongCode },
    });
    expectError(fifth, 401, 'UNAUTHENTICATED');
    expect(apiErrorSchema.parse(fifth.body).error.message).toContain('Too many wrong codes');
    // The browser forgets the dead challenge too.
    expect(
      fifth.res.headers.getSetCookie().some((header) => header.startsWith(`${CHALLENGE_COOKIE}=;`)),
    ).toBe(true);
    // Even the right code doesn't help now: the password must be entered again.
    expectError(
      await call('POST', '/api/auth/login/code', { cookie: challenge, body: { code: right } }),
      401,
      'UNAUTHENTICATED',
    );

    const late = await passwordStep(user.email, user.password);
    await prisma.loginChallenge.updateMany({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expectError(
      await call('POST', '/api/auth/login/code', { cookie: late, body: { code: right } }),
      401,
      'UNAUTHENTICATED',
    );

    expectError(
      await call('POST', '/api/auth/login/code', { body: { code: right } }),
      401,
      'UNAUTHENTICATED',
    );
  });

  it('signs in without asking for a code when two-factor login is off', async () => {
    const user = await createTestUser({ role: 'REQUESTER' });
    const login = await call('POST', '/api/auth/login', {
      body: { email: user.email, password: user.password },
    });
    expect(authResponseSchema.parse(login.body).user.twoFactorEnabled).toBe(false);
  });
});

describe('setting it up', () => {
  it('lets a Support account without it do nothing else until it is on', async () => {
    const sam = await createTestUser({ role: 'SUPPORT', twoFactor: false });

    // Signed in, but told to set it up first.
    const login = await call('POST', '/api/auth/login', {
      body: { email: sam.email, password: sam.password },
    });
    const auth = authResponseSchema.parse(login.body);
    expect(auth.user.mustSetUpTwoFactor).toBe(true);
    expectError(
      await call('GET', '/api/tickets', { token: auth.accessToken }),
      403,
      'TWO_FACTOR_SETUP_REQUIRED',
    );

    // The status and the setup work.
    const status = await call('GET', '/api/auth/two-factor', { token: auth.accessToken });
    expect(twoFactorStatusSchema.parse(status.body)).toMatchObject({
      enabled: false,
      required: true,
    });

    expectError(
      await call('POST', '/api/auth/two-factor/setup', {
        token: auth.accessToken,
        body: { password: 'wrong-password' },
      }),
      400,
      'VALIDATION_ERROR',
    );
    const setup = twoFactorSetupSchema.parse(
      (
        await call('POST', '/api/auth/two-factor/setup', {
          token: auth.accessToken,
          body: { password: sam.password },
        })
      ).body,
    );
    expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(setup.otpauthUri).toContain(`secret=${setup.secret}`);
    // Stored encrypted, never as it is.
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: sam.id } });
    expect(stored.totpSecret).not.toContain(setup.secret);
    expect(stored.totpEnabledAt).toBeNull();

    // A wrong first code changes nothing; the right one switches it on.
    const code = totpCode(setup.secret, stepAt(Date.now()));
    expectError(
      await call('POST', '/api/auth/two-factor/enable', {
        token: auth.accessToken,
        body: { code: code === '000000' ? '111111' : '000000' },
      }),
      400,
      'VALIDATION_ERROR',
    );
    const enabled = await call('POST', '/api/auth/two-factor/enable', {
      token: auth.accessToken,
      body: { code },
    });
    const { recoveryCodes } = recoveryCodesSchema.parse(enabled.body);
    expect(recoveryCodes).toHaveLength(10);
    expect(recoveryCodes[0]).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/);

    // A fresh token (as after POST /auth/refresh) opens everything again.
    const refreshed = await call('POST', '/api/auth/refresh', {
      cookie: cookiePair(login.res, REFRESH_COOKIE),
    });
    const fresh = authResponseSchema.parse(refreshed.body);
    expect(fresh.user).toMatchObject({ twoFactorEnabled: true, mustSetUpTwoFactor: false });
    expect((await call('GET', '/api/tickets', { token: fresh.accessToken })).status).toBe(200);

    // Setting it up again needs it switched off first.
    expectError(
      await call('POST', '/api/auth/two-factor/setup', {
        token: fresh.accessToken,
        body: { password: sam.password },
      }),
      409,
      'CONFLICT',
    );
  });
});

describe('recovery codes', () => {
  it('each work once in place of the app, and new ones void the old ones', async () => {
    const user = await createTestUser({ role: 'SUPPORT', twoFactor: false });
    const token = authResponseSchema.parse(
      (
        await call('POST', '/api/auth/login', {
          body: { email: user.email, password: user.password },
        })
      ).body,
    ).accessToken;
    const { secret } = twoFactorSetupSchema.parse(
      (
        await call('POST', '/api/auth/two-factor/setup', {
          token,
          body: { password: user.password },
        })
      ).body,
    );
    const { recoveryCodes } = recoveryCodesSchema.parse(
      (
        await call('POST', '/api/auth/two-factor/enable', {
          token,
          body: { code: totpCode(secret, stepAt(Date.now())) },
        })
      ).body,
    );

    // A recovery code instead of the app's code, typed in lower case without the dash.
    const typed = recoveryCodes[0]!.replace('-', '').toLowerCase();
    let challenge = await passwordStep(user.email, user.password);
    const withRecovery = await call('POST', '/api/auth/login/code', {
      cookie: challenge,
      body: { code: typed },
    });
    expect(withRecovery.status).toBe(200);
    const fresh = authResponseSchema.parse(withRecovery.body).accessToken;
    // Used up.
    challenge = await passwordStep(user.email, user.password);
    expectError(
      await call('POST', '/api/auth/login/code', {
        cookie: challenge,
        body: { code: recoveryCodes[0] },
      }),
      400,
      'VALIDATION_ERROR',
    );
    expect(
      twoFactorStatusSchema.parse(
        (await call('GET', '/api/auth/two-factor', { token: fresh })).body,
      ).recoveryCodesLeft,
    ).toBe(9);

    // New codes: password and a current code needed; the old codes stop working.
    const renewed = await call('POST', '/api/auth/two-factor/recovery-codes', {
      token: fresh,
      body: { password: user.password, code: await freshCode(user.id, secret) },
    });
    const next = recoveryCodesSchema.parse(renewed.body).recoveryCodes;
    expect(next).toHaveLength(10);
    challenge = await passwordStep(user.email, user.password);
    expectError(
      await call('POST', '/api/auth/login/code', {
        cookie: challenge,
        body: { code: recoveryCodes[1] },
      }),
      400,
      'VALIDATION_ERROR',
    );
    expect(
      (await call('POST', '/api/auth/login/code', { cookie: challenge, body: { code: next[0] } }))
        .status,
    ).toBe(200);
  });
});

describe('turning it off', () => {
  it('is for requesters, with the password and a current code', async () => {
    const rita = await createTestUser({ role: 'REQUESTER', twoFactor: true });
    const right = await freshCode(rita.id, rita.totpSecret!);
    expectError(
      await call('POST', '/api/auth/two-factor/disable', {
        token: rita.token,
        body: { password: rita.password, code: right === '000000' ? '111111' : '000000' },
      }),
      400,
      'VALIDATION_ERROR',
    );
    expect(
      (
        await call('POST', '/api/auth/two-factor/disable', {
          token: rita.token,
          body: { password: rita.password, code: await freshCode(rita.id, rita.totpSecret!) },
        })
      ).status,
    ).toBe(204);
    expect(
      twoFactorStatusSchema.parse(
        (await call('GET', '/api/auth/two-factor', { token: rita.token })).body,
      ),
    ).toMatchObject({ enabled: false, recoveryCodesLeft: 0 });
    // The next login needs no code.
    const login = await call('POST', '/api/auth/login', {
      body: { email: rita.email, password: rita.password },
    });
    expect(authResponseSchema.parse(login.body).user.twoFactorEnabled).toBe(false);

    // Support and Admin can't.
    const sam = await createTestUser({ role: 'SUPPORT' });
    expectError(
      await call('POST', '/api/auth/two-factor/disable', {
        token: sam.token,
        body: { password: sam.password, code: await freshCode(sam.id, sam.totpSecret!) },
      }),
      403,
      'FORBIDDEN',
    );
  });
});

describe("an admin's reset", () => {
  it('switches it off for another person and signs them out everywhere', async () => {
    const ada = await createTestUser({ role: 'ADMIN' });
    const sam = await createTestUser({ role: 'SUPPORT' });
    const challenge = await passwordStep(sam.email, sam.password);
    const signedIn = await call('POST', '/api/auth/login/code', {
      cookie: challenge,
      body: { code: await freshCode(sam.id, sam.totpSecret!) },
    });
    const samRefresh = cookiePair(signedIn.res, REFRESH_COOKIE);

    // Not one's own, and not for anyone but an admin.
    expectError(
      await call('DELETE', `/api/users/${ada.id}/two-factor`, { token: ada.token }),
      403,
      'FORBIDDEN',
    );
    expectError(
      await call('DELETE', `/api/users/${ada.id}/two-factor`, { token: sam.token }),
      403,
      'FORBIDDEN',
    );

    const reset = await call('DELETE', `/api/users/${sam.id}/two-factor`, { token: ada.token });
    expect(reset.status).toBe(200);
    expect(userSchema.parse(reset.body).twoFactorEnabled).toBe(false);

    // Signed out everywhere; at the next login Sam must set it up again.
    expectError(
      await call('POST', '/api/auth/refresh', { cookie: samRefresh }),
      401,
      'UNAUTHENTICATED',
    );
    const login = await call('POST', '/api/auth/login', {
      body: { email: sam.email, password: sam.password },
    });
    expect(
      publicUserSchema.parse(authResponseSchema.parse(login.body).user).mustSetUpTwoFactor,
    ).toBe(true);
    const audit = await prisma.auditLog.findFirst({
      where: { action: 'TWO_FACTOR_RESET', entityId: sam.id },
    });
    expect(audit?.actorId).toBe(ada.id);

    // Nothing to reset any more.
    expectError(
      await call('DELETE', `/api/users/${sam.id}/two-factor`, { token: ada.token }),
      409,
      'CONFLICT',
    );
  });
});
