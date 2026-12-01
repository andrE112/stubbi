// Integration tests for the emailed "set your password" links (ADR-012): new accounts, an
// admin's reset and "Forgot your password?". No email leaves the tests: the mailer is
// replaced by a stand-in that remembers what would have been sent, so a test can read the
// link like the person would.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUserResponseSchema } from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { sendEmail } from '../../lib/mailer.ts';
import { issueRefreshToken } from '../../lib/tokens.ts';
import {
  DEFAULT_PASSWORD,
  cleanUpTestData,
  createTestUser,
  expectApiError,
  startTestServer,
  trackUser,
} from '../../test-helpers.ts';

vi.mock('../../lib/mailer.ts', () => ({ sendEmail: vi.fn(() => Promise.resolve()) }));

const app = startTestServer();
const NEW_PASSWORD = 'Brand-New-Pass-42!';

beforeEach(() => {
  vi.mocked(sendEmail).mockReset();
  vi.mocked(sendEmail).mockResolvedValue(undefined);
});

afterAll(async () => {
  await app.close();
  await cleanUpTestData();
});

/** The emails sent to this address so far, oldest first. */
function emailsTo(address: string) {
  return vi
    .mocked(sendEmail)
    .mock.calls.map(([email]) => email)
    .filter((e) => e.to === address);
}

/** The token from the newest email to this address, as the person would click it. */
function tokenFromLastEmail(address: string): string {
  const email = emailsTo(address).at(-1);
  expect(email).toBeDefined();
  const match = /\/set-password#token=([A-Za-z0-9_-]+)/.exec(email!.text);
  expect(match).not.toBeNull();
  return match![1]!;
}

function setPassword(token: string, newPassword = NEW_PASSWORD) {
  return app.request('POST', '/api/auth/password-token', { body: { token, newPassword } });
}

function forgot(email: string) {
  return app.request('POST', '/api/auth/password-forgotten', { body: { email } });
}

/**
 * Asks for a forgot-password link and waits for its email: the API answers at once and
 * sends the email afterwards, in the background (so the answer time says nothing).
 */
async function forgotAndWait(email: string) {
  const before = emailsTo(email).length;
  const response = await forgot(email);
  await vi.waitFor(() => expect(emailsTo(email)).toHaveLength(before + 1));
  return response;
}

/** Gives background work (e.g. a request for an unknown email) the time to finish. */
function settle() {
  return new Promise((resolve) => setTimeout(resolve, 100));
}

describe('new accounts (ADR-012)', () => {
  it('get a link instead of a password the admin could see', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const email = `link-new-${Date.now()}@stubbi.local`;

    const response = await app.request('POST', '/api/users', {
      token: admin.token,
      body: { email, fullName: 'Linda Link', role: 'REQUESTER' },
    });
    expect(response.status).toBe(201);
    const created = createUserResponseSchema.parse(response.body);
    trackUser(created.user.id);
    // No password anywhere in the answer, only whether the email went out.
    expect(created.emailSent).toBe(true);
    expect(JSON.stringify(response.body)).not.toMatch(/"(password|temporaryPassword)"\s*:/);
    expect(created.user.mustChangePassword).toBe(false);

    const [mail] = emailsTo(email);
    expect(mail!.subject).toContain('choose your password');
    expect(mail!.text).toContain('24 hours');

    // Nobody can log in before the password is chosen.
    expect((await app.login(email, DEFAULT_PASSWORD)).response.status).toBe(401);

    expect((await setPassword(tokenFromLastEmail(email))).status).toBe(204);
    expect((await app.login(email, NEW_PASSWORD)).response.status).toBe(200);
  });

  it('still exist when the email could not be sent', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    vi.mocked(sendEmail).mockRejectedValueOnce(new Error('mail server down'));
    const email = `link-nomail-${Date.now()}@stubbi.local`;

    const response = await app.request('POST', '/api/users', {
      token: admin.token,
      body: { email, fullName: 'Nora Nomail', role: 'REQUESTER' },
    });
    expect(response.status).toBe(201);
    const created = createUserResponseSchema.parse(response.body);
    trackUser(created.user.id);
    expect(created.emailSent).toBe(false);
    // The link made for the unsent email is voided at once.
    const open = await prisma.passwordToken.count({
      where: { userId: created.user.id, usedAt: null, voidedAt: null },
    });
    expect(open).toBe(0);
  });
});

describe("an admin's reset (ADR-012)", () => {
  it('emails a link, stops the old password and every session at once, keeps two-factor login', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const target = await createTestUser({ role: 'SUPPORT' });
    const before = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    // A session of theirs (as after a login with password and code).
    const { token: refreshToken } = await issueRefreshToken(target.id);

    const response = await app.request('POST', `/api/users/${target.id}/password-reset`, {
      token: admin.token,
    });
    expect(response.status).toBe(200);
    expect(JSON.stringify(response.body)).not.toMatch(/"(password|temporaryPassword)"\s*:/);
    expect(emailsTo(target.email)).toHaveLength(1);

    // The old password and the old session are dead.
    expect((await app.login(target.email, DEFAULT_PASSWORD)).response.status).toBe(401);
    expectApiError(
      await app.request('POST', '/api/auth/refresh', { refreshToken }),
      401,
      'UNAUTHENTICATED',
    );

    // A new password through the link; the next login still asks for the code.
    expect((await setPassword(tokenFromLastEmail(target.email))).status).toBe(204);
    const { response: login } = await app.login(target.email, NEW_PASSWORD);
    expect(login.status).toBe(200);
    expect(login.body).toMatchObject({ twoFactorRequired: true });

    // Two-factor login exactly as it was.
    const after = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(after.totpSecret).toBe(before.totpSecret);
    expect(after.totpEnabledAt).toEqual(before.totpEnabledAt);
  });

  it('changes nothing when the email could not be sent', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const target = await createTestUser();
    vi.mocked(sendEmail).mockRejectedValueOnce(new Error('mail server down'));

    const response = await app.request('POST', `/api/users/${target.id}/password-reset`, {
      token: admin.token,
    });
    expectApiError(response, 502, 'EMAIL_NOT_SENT');
    // The old password still works.
    expect((await app.login(target.email, DEFAULT_PASSWORD)).response.status).toBe(200);
  });

  it('is refused for a deactivated account', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const target = await createTestUser({ isActive: false });
    expectApiError(
      await app.request('POST', `/api/users/${target.id}/password-reset`, { token: admin.token }),
      409,
      'CONFLICT',
    );
    expect(emailsTo(target.email)).toHaveLength(0);
  });
});

describe('Forgot your password? (ADR-012)', () => {
  it('answers the same for every email, and only active accounts get an email', async () => {
    const active = await createTestUser();
    const inactive = await createTestUser({ isActive: false });

    for (const email of [active.email, inactive.email, `nobody-${Date.now()}@stubbi.local`]) {
      const response = await forgot(email);
      expect(response.status).toBe(204);
      expect(response.body).toBeUndefined();
    }
    await vi.waitFor(() => expect(emailsTo(active.email)).toHaveLength(1));
    await settle();
    expect(emailsTo(active.email)[0]!.text).toContain('ignore this email');
    expect(emailsTo(inactive.email)).toHaveLength(0);
  });

  it('changes nothing until the password is actually set: the old one keeps working', async () => {
    const person = await createTestUser();
    const { refreshToken } = await app.login(person.email, DEFAULT_PASSWORD);

    expect((await forgotAndWait(person.email)).status).toBe(204);

    // Someone else asked: the owner ignores the email and simply carries on.
    expect((await app.login(person.email, DEFAULT_PASSWORD)).response.status).toBe(200);
    expect((await app.request('POST', '/api/auth/refresh', { refreshToken })).status).toBe(200);
  });

  it('never voids a link an admin sent, but a newer forgot-password link voids an older one', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const person = await createTestUser();
    await app.request('POST', `/api/users/${person.id}/password-reset`, { token: admin.token });
    const adminToken = tokenFromLastEmail(person.email);

    await forgotAndWait(person.email);
    const firstForgot = tokenFromLastEmail(person.email);
    await forgotAndWait(person.email);
    const secondForgot = tokenFromLastEmail(person.email);

    expectApiError(await setPassword(firstForgot), 400, 'PASSWORD_LINK_INVALID');
    // The admin's link still works (and using it voids the rest).
    expect((await setPassword(adminToken)).status).toBe(204);
    expectApiError(await setPassword(secondForgot), 400, 'PASSWORD_LINK_INVALID');
  });

  it('lasts one hour', async () => {
    const person = await createTestUser();
    const started = Date.now();
    await forgotAndWait(person.email);
    const link = await prisma.passwordToken.findFirstOrThrow({
      where: { userId: person.id, kind: 'FORGOTTEN' },
    });
    const minutes = (link.expiresAt.getTime() - started) / 60_000;
    expect(minutes).toBeGreaterThan(59);
    expect(minutes).toBeLessThan(61);
  });
});

describe('POST /api/auth/password-token (ADR-012)', () => {
  it('sets the password, ends every session, clears a forced change, keeps two-factor login', async () => {
    const person = await createTestUser({ mustChangePassword: true });
    const { refreshToken } = await app.login(person.email, DEFAULT_PASSWORD);
    await forgotAndWait(person.email);

    expect((await setPassword(tokenFromLastEmail(person.email))).status).toBe(204);

    expectApiError(
      await app.request('POST', '/api/auth/refresh', { refreshToken }),
      401,
      'UNAUTHENTICATED',
    );
    expect((await app.login(person.email, DEFAULT_PASSWORD)).response.status).toBe(401);
    const { response } = await app.login(person.email, NEW_PASSWORD);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ user: { mustChangePassword: false } });

    const entries = await prisma.auditLog.findMany({
      where: { action: 'PASSWORD_SET_WITH_LINK', entityId: person.id },
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actorId: person.id, details: { kind: 'FORGOTTEN' } });
  });

  it('works only once, and never for an unknown or expired link', async () => {
    const person = await createTestUser();
    await forgotAndWait(person.email);
    const token = tokenFromLastEmail(person.email);

    expect((await setPassword(token)).status).toBe(204);
    expectApiError(await setPassword(token, 'Another-Pass-77!'), 400, 'PASSWORD_LINK_INVALID');
    expectApiError(await setPassword('x'.repeat(43)), 400, 'PASSWORD_LINK_INVALID');

    await forgotAndWait(person.email);
    const late = tokenFromLastEmail(person.email);
    await prisma.passwordToken.updateMany({
      where: { userId: person.id, usedAt: null, voidedAt: null },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expectApiError(await setPassword(late), 400, 'PASSWORD_LINK_INVALID');
  });

  it('keeps the password rules, and stores nothing but the hash of a link', async () => {
    const person = await createTestUser();
    await forgotAndWait(person.email);
    const token = tokenFromLastEmail(person.email);

    expectApiError(await setPassword(token, 'short'), 400, 'VALIDATION_ERROR');
    const stored = await prisma.passwordToken.findFirstOrThrow({ where: { userId: person.id } });
    expect(stored.tokenHash).not.toContain(token);
    // The refused try didn't use the link up.
    expect((await setPassword(token)).status).toBe(204);
  });

  it('does nothing for a deactivated account', async () => {
    const person = await createTestUser();
    await forgotAndWait(person.email);
    const token = tokenFromLastEmail(person.email);
    await prisma.user.update({ where: { id: person.id }, data: { isActive: false } });

    expectApiError(await setPassword(token), 400, 'PASSWORD_LINK_INVALID');
  });
});

describe('changing the email address (ADR-012)', () => {
  it('voids the links sent to the old address', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const person = await createTestUser();
    await forgotAndWait(person.email);
    const oldLink = tokenFromLastEmail(person.email);

    const changed = await app.request('PATCH', `/api/users/${person.id}`, {
      token: admin.token,
      body: { email: `moved-${Date.now()}@stubbi.local` },
    });
    expect(changed.status).toBe(200);
    expectApiError(await setPassword(oldLink), 400, 'PASSWORD_LINK_INVALID');
  });
});

describe('timing (ADR-012)', () => {
  it('answers before the link is made and emailed, so the answer time says nothing', async () => {
    const person = await createTestUser();
    // A mail server that takes a long time: the answer must not wait for it.
    let release: () => void = () => {};
    vi.mocked(sendEmail).mockImplementationOnce(
      () => new Promise<void>((resolve) => (release = resolve)),
    );

    const started = Date.now();
    const response = await forgot(person.email);
    expect(response.status).toBe(204);
    expect(Date.now() - started).toBeLessThan(1000);
    await vi.waitFor(() => expect(emailsTo(person.email)).toHaveLength(1));
    release();
  });
});
