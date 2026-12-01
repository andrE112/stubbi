// Integration tests for /api/users (F-04, ADR-007): the real app on a random port, called
// with fetch against the test database. Every test creates its own users with unique
// names and emails, and the suite deletes them again afterwards.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  authResponseSchema,
  pageSchema,
  passwordSchema,
  temporaryPasswordResponseSchema,
  userListItemSchema,
  userSchema,
  type Role,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { closeAllStreams } from '../notifications/notifications.stream.ts';
import { verifyPassword } from '../../lib/password.ts';
import {
  DEFAULT_PASSWORD,
  cleanUpTestData,
  createTestUser,
  expectApiError,
  startTestServer,
  trackUser,
} from '../../test-helpers.ts';

const app = startTestServer();

afterAll(async () => {
  await app.close();
  await cleanUpTestData();
});

/** A short random lower-case string that makes names and emails unique to one test run. */
function uniqueTag() {
  return randomUUID().replaceAll('-', '').slice(0, 10);
}

/** An admin to act as: the token is already signed, no login needed. */
function createAdmin() {
  return createTestUser({ role: 'ADMIN', fullName: 'Test Admin' });
}

/** Reads the audit entries of one user, oldest first. */
function auditEntriesFor(userId: number) {
  return prisma.auditLog.findMany({
    where: { entityType: 'User', entityId: userId },
    orderBy: { id: 'asc' },
  });
}

describe('access control', () => {
  const neverCreatedEmail = `never-created-${uniqueTag()}@stubbi.local`;

  // `{id}` is replaced by the ID of a real user, so no request depends on a guessed ID.
  const endpoints = [
    { method: 'GET', path: '/api/users' },
    { method: 'GET', path: '/api/users/{id}' },
    {
      method: 'POST',
      path: '/api/users',
      body: { email: neverCreatedEmail, fullName: 'Never', role: 'ADMIN' },
    },
    { method: 'PATCH', path: '/api/users/{id}', body: { fullName: 'Changed By Mistake' } },
    { method: 'POST', path: '/api/users/{id}/password-reset' },
  ];

  let victimId: number;
  const tokens = {} as Record<string, string>;

  beforeAll(async () => {
    victimId = (await createTestUser({ fullName: 'Untouched Victim' })).id;
    tokens.requester = (await createTestUser({ role: 'REQUESTER' })).token;
    tokens.support = (await createTestUser({ role: 'SUPPORT' })).token;
    // Roles that would be allowed, but whose temporary password is still in use.
    tokens.adminMustChange = (
      await createTestUser({ role: 'ADMIN', mustChangePassword: true })
    ).token;
    tokens.supportMustChange = (
      await createTestUser({ role: 'SUPPORT', mustChangePassword: true })
    ).token;
    tokens.requesterMustChange = (
      await createTestUser({ role: 'REQUESTER', mustChangePassword: true })
    ).token;
  });

  function send(endpoint: (typeof endpoints)[number], token?: string) {
    return app.request(endpoint.method, endpoint.path.replace('{id}', String(victimId)), {
      token,
      body: endpoint.body,
    });
  }

  it.each(endpoints)('$method $path needs a login', async (endpoint) => {
    expectApiError(await send(endpoint), 401, 'UNAUTHENTICATED');
  });

  it.each(endpoints)('$method $path is forbidden for requesters and support', async (endpoint) => {
    expectApiError(await send(endpoint, tokens.requester), 403, 'FORBIDDEN');
    expectApiError(await send(endpoint, tokens.support), 403, 'FORBIDDEN');
  });

  it.each(endpoints)(
    '$method $path answers PASSWORD_CHANGE_REQUIRED while the temporary password is in use',
    async (endpoint) => {
      expectApiError(await send(endpoint, tokens.adminMustChange), 403, 'PASSWORD_CHANGE_REQUIRED');
      expectApiError(
        await send(endpoint, tokens.supportMustChange),
        403,
        'PASSWORD_CHANGE_REQUIRED',
      );
      expectApiError(
        await send(endpoint, tokens.requesterMustChange),
        403,
        'PASSWORD_CHANGE_REQUIRED',
      );
    },
  );

  it('changed nothing in any of those requests', async () => {
    const victim = await prisma.user.findUniqueOrThrow({ where: { id: victimId } });
    expect(victim.fullName).toBe('Untouched Victim');
    expect(victim.mustChangePassword).toBe(false);
    expect(await auditEntriesFor(victimId)).toHaveLength(0);

    const neverCreated = await prisma.user.findFirst({
      where: { email: neverCreatedEmail },
    });
    expect(neverCreated).toBeNull();
  });
});

describe('GET /api/users', () => {
  const tag = uniqueTag();
  // Search words that appear only in one user's name or only in one user's email.
  const nameWord = `nm${uniqueTag()}`;
  const emailWord = `ml${uniqueTag()}`;
  let admin: Awaited<ReturnType<typeof createAdmin>>;

  beforeAll(async () => {
    admin = await createAdmin();

    // Created out of order on purpose: the list must sort them by name.
    const people: Array<[string, Role, boolean]> = [
      ['Erin', 'REQUESTER', false],
      ['Alice', 'REQUESTER', true],
      ['Dave', 'ADMIN', true],
      ['Bob', 'SUPPORT', true],
      ['Carol', 'SUPPORT', false],
    ];
    for (const [name, role, isActive] of people) {
      await createTestUser({
        fullName: `${tag} ${name}`,
        email: `${name.toLowerCase()}-${tag}@stubbi.local`,
        role,
        isActive,
      });
    }

    await createTestUser({
      fullName: `Only In Name ${nameWord}`,
      email: `plain-${uniqueTag()}@stubbi.local`,
    });
    await createTestUser({ fullName: 'Plain Name', email: `${emailWord}@stubbi.local` });
  });

  /** Lists users with the query string, returns the full names of the items and the page. */
  async function list(query: string) {
    const response = await app.request('GET', `/api/users?${query}`, { token: admin.token });
    expect(response.status).toBe(200);
    const page = pageSchema(userSchema).parse(response.body);
    return { page, names: page.items.map((user) => user.fullName.replace(`${tag} `, '')) };
  }

  it('returns users sorted by full name, in the shape of the shared schema', async () => {
    const { page, names } = await list(`q=${tag}`);

    expect(names).toEqual(['Alice', 'Bob', 'Carol', 'Dave', 'Erin']);
    expect(page).toMatchObject({ page: 1, pageSize: 20, total: 5 });
    // The password hash must never leave the server.
    expect(JSON.stringify(page)).not.toContain('passwordHash');
    expect(JSON.stringify(page)).not.toContain('argon2');
  });

  it('sorts by email, role and status in both directions', async () => {
    // The emails start with the first names, so they sort the same way.
    expect((await list(`q=${tag}&sort=email&order=desc`)).names).toEqual([
      'Erin',
      'Dave',
      'Carol',
      'Bob',
      'Alice',
    ]);
    // Roles in their declared order (Requester, Support, Admin); the id breaks ties, and the
    // people were created in the order Erin, Alice, Dave, Bob, Carol.
    expect((await list(`q=${tag}&sort=role&order=asc`)).names).toEqual([
      'Erin',
      'Alice',
      'Bob',
      'Carol',
      'Dave',
    ]);
    // Ascending status: active accounts first.
    expect((await list(`q=${tag}&sort=status&order=asc`)).names).toEqual([
      'Alice',
      'Dave',
      'Bob',
      'Erin',
      'Carol',
    ]);
    expect((await list(`q=${tag}&sort=name&order=desc`)).names).toEqual([
      'Erin',
      'Dave',
      'Carol',
      'Bob',
      'Alice',
    ]);
    const unknown = await app.request('GET', '/api/users?sort=password', { token: admin.token });
    expect(unknown.status).toBe(400);
  });

  it('paginates with page and pageSize', async () => {
    const first = await list(`q=${tag}&pageSize=2&page=1`);
    expect(first.names).toEqual(['Alice', 'Bob']);
    expect(first.page).toMatchObject({ page: 1, pageSize: 2, total: 5 });

    expect((await list(`q=${tag}&pageSize=2&page=2`)).names).toEqual(['Carol', 'Dave']);
    expect((await list(`q=${tag}&pageSize=2&page=3`)).names).toEqual(['Erin']);

    // Past the last page: no items, but the total is still reported.
    const beyond = await list(`q=${tag}&pageSize=2&page=4`);
    expect(beyond.names).toEqual([]);
    expect(beyond.page.total).toBe(5);
  });

  it('searches names and emails, ignoring upper and lower case', async () => {
    expect((await list(`q=${tag.toUpperCase()}`)).page.total).toBe(5);

    const byName = await list(`q=${nameWord.toUpperCase()}`);
    expect(byName.page.items.map((user) => user.fullName)).toEqual([`Only In Name ${nameWord}`]);

    const byEmail = await list(`q=${emailWord.toUpperCase()}`);
    expect(byEmail.page.items.map((user) => user.email)).toEqual([`${emailWord}@stubbi.local`]);
  });

  it('treats an empty search as no search', async () => {
    const { page } = await list('q=&pageSize=100');
    expect(page.total).toBeGreaterThanOrEqual(7);
  });

  it('does not treat % or _ in the search as wildcards', async () => {
    // As wildcards, "%" would match any ending and "_" any single character, so both
    // searches would find the five users of this test. As plain characters they find none.
    expect((await list(`q=${tag}%25`)).page.total).toBe(0);
    expect((await list(`q=${tag.slice(0, 4)}_${tag.slice(5)}`)).page.total).toBe(0);

    // The same characters are found when they really are part of an email address.
    const word = `snake_case_${uniqueTag()}`;
    await createTestUser({ email: `${word}@stubbi.local` });
    expect((await list(`q=${word}`)).page.total).toBe(1);
  });

  it('filters by role', async () => {
    expect((await list(`q=${tag}&role=SUPPORT`)).names).toEqual(['Bob', 'Carol']);
    expect((await list(`q=${tag}&role=ADMIN`)).names).toEqual(['Dave']);
  });

  it('filters by isActive', async () => {
    expect((await list(`q=${tag}&isActive=false`)).names).toEqual(['Carol', 'Erin']);
    expect((await list(`q=${tag}&isActive=true`)).names).toEqual(['Alice', 'Bob', 'Dave']);
  });

  it('combines filters', async () => {
    expect((await list(`q=${tag}&role=SUPPORT&isActive=true`)).names).toEqual(['Bob']);
    expect((await list(`q=${tag}&role=ADMIN&isActive=false`)).names).toEqual([]);
  });

  it('rejects an invalid query with 400', async () => {
    for (const query of ['page=0', 'pageSize=101', 'pageSize=abc', 'role=BOSS', 'isActive=maybe']) {
      const response = await app.request('GET', `/api/users?${query}`, { token: admin.token });
      const error = expectApiError(response, 400, 'VALIDATION_ERROR');
      expect(error.details?.length).toBeGreaterThan(0);
    }
  });
});

describe('GET /api/users/:id', () => {
  it('returns one user', async () => {
    const admin = await createAdmin();
    const other = await createTestUser({ fullName: 'Find Me', role: 'SUPPORT' });

    const response = await app.request('GET', `/api/users/${other.id}`, { token: admin.token });
    expect(response.status).toBe(200);
    expect(userSchema.parse(response.body)).toMatchObject({
      id: other.id,
      email: other.email,
      fullName: 'Find Me',
      role: 'SUPPORT',
      isActive: true,
      mustChangePassword: false,
    });
  });

  it('answers 404 for an unknown or malformed ID', async () => {
    const admin = await createAdmin();

    // 2147483647 is the largest ID the database can hold; nobody has it.
    for (const id of ['2147483647', '99999999999', '0', '-1', '1.5', 'abc', '01']) {
      const response = await app.request('GET', `/api/users/${id}`, { token: admin.token });
      expectApiError(response, 404, 'NOT_FOUND');
    }
  });
});

describe('POST /api/users', () => {
  it('creates a user whose temporary password works for logging in', async () => {
    const admin = await createAdmin();
    const email = `New-${uniqueTag()}@Stubbi.local`;

    const response = await app.request('POST', '/api/users', {
      token: admin.token,
      // Surrounding spaces and capital letters are cleaned up by the shared schema.
      body: { email: ` ${email} `, fullName: '  New Person ', role: 'ADMIN' },
    });
    expect(response.status).toBe(201);

    const { user, temporaryPassword } = temporaryPasswordResponseSchema.parse(response.body);
    trackUser(user.id);
    expect(user).toMatchObject({
      email: email.toLowerCase(),
      fullName: 'New Person',
      role: 'ADMIN',
      isActive: true,
      mustChangePassword: true,
    });
    // The generated password follows the same rules as a password a user chooses.
    expect(passwordSchema.safeParse(temporaryPassword).success).toBe(true);

    // Only a hash is stored.
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.passwordHash).not.toContain(temporaryPassword);
    expect(verifyPassword(temporaryPassword, stored.passwordHash)).toBe(true);

    // The real login accepts it, and the session is limited until the password is changed.
    const { response: loginResponse } = await app.login(user.email, temporaryPassword);
    expect(loginResponse.status).toBe(200);
    const auth = authResponseSchema.parse(loginResponse.body);
    expect(auth.user.mustChangePassword).toBe(true);

    const blocked = await app.request('GET', '/api/users', { token: auth.accessToken });
    expectApiError(blocked, 403, 'PASSWORD_CHANGE_REQUIRED');
  });

  it('generates a different password every time', async () => {
    const admin = await createAdmin();
    const passwords = new Set<string>();

    for (let i = 0; i < 3; i += 1) {
      const response = await app.request('POST', '/api/users', {
        token: admin.token,
        body: {
          email: `pw-${uniqueTag()}@stubbi.local`,
          fullName: 'Password Person',
          role: 'REQUESTER',
        },
      });
      const { user, temporaryPassword } = temporaryPasswordResponseSchema.parse(response.body);
      trackUser(user.id);
      passwords.add(temporaryPassword);
    }

    expect(passwords.size).toBe(3);
  });

  it('answers 409 CONFLICT for an email that is already used, whatever its case', async () => {
    const admin = await createAdmin();
    const existing = await createTestUser();

    for (const email of [existing.email, existing.email.toUpperCase()]) {
      const response = await app.request('POST', '/api/users', {
        token: admin.token,
        body: { email, fullName: 'Second Person', role: 'REQUESTER' },
      });
      const error = expectApiError(response, 409, 'CONFLICT');
      expect(error.message).toContain('email');
    }
  });

  it('rejects invalid fields with 400 and says which ones', async () => {
    const admin = await createAdmin();

    const response = await app.request('POST', '/api/users', {
      token: admin.token,
      body: { email: 'not-an-email', fullName: 'X', role: 'BOSS' },
    });
    const error = expectApiError(response, 400, 'VALIDATION_ERROR');
    expect(error.details?.map((detail) => detail.path).sort()).toEqual([
      'email',
      'fullName',
      'role',
    ]);

    const missing = await app.request('POST', '/api/users', { token: admin.token, body: {} });
    expectApiError(missing, 400, 'VALIDATION_ERROR');
  });

  it('writes an audit entry without the password', async () => {
    const admin = await createAdmin();
    const response = await app.request('POST', '/api/users', {
      token: admin.token,
      body: { email: `audit-${uniqueTag()}@stubbi.local`, fullName: 'Audited', role: 'SUPPORT' },
    });
    const { user, temporaryPassword } = temporaryPasswordResponseSchema.parse(response.body);
    trackUser(user.id);

    const entries = await auditEntriesFor(user.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actorId: admin.id,
      action: 'USER_CREATED',
      entityType: 'User',
      entityId: user.id,
      details: { email: user.email, role: 'SUPPORT' },
    });
    expect(JSON.stringify(entries[0])).not.toContain(temporaryPassword);
  });
});

describe('PATCH /api/users/:id', () => {
  it('changes only the fields that are sent', async () => {
    const admin = await createAdmin();
    const target = await createTestUser({ fullName: 'Before', role: 'REQUESTER' });
    const newEmail = `after-${uniqueTag()}@stubbi.local`;

    const response = await app.request('PATCH', `/api/users/${target.id}`, {
      token: admin.token,
      body: { fullName: 'After', email: newEmail },
    });
    expect(response.status).toBe(200);
    expect(userSchema.parse(response.body)).toMatchObject({
      id: target.id,
      fullName: 'After',
      email: newEmail,
      role: 'REQUESTER',
      isActive: true,
    });

    const stored = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(stored).toMatchObject({ fullName: 'After', email: newEmail, role: 'REQUESTER' });

    const entries = await auditEntriesFor(target.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actorId: admin.id,
      action: 'USER_UPDATED',
      details: { fields: ['email', 'fullName'] },
    });
  });

  it('keeps the sessions of a user whose name changes', async () => {
    const admin = await createAdmin();
    const target = await createTestUser();
    const { refreshToken } = await app.login(target.email, target.password);

    await app.request('PATCH', `/api/users/${target.id}`, {
      token: admin.token,
      body: { fullName: 'Renamed' },
    });

    const refresh = await app.request('POST', '/api/auth/refresh', { refreshToken });
    expect(refresh.status).toBe(200);
  });

  it('does nothing, and logs nothing, when the values are unchanged', async () => {
    const admin = await createAdmin();
    const target = await createTestUser({ fullName: 'Same', role: 'SUPPORT' });

    const response = await app.request('PATCH', `/api/users/${target.id}`, {
      token: admin.token,
      body: { fullName: 'Same', role: 'SUPPORT', isActive: true },
    });
    expect(response.status).toBe(200);
    expect(await auditEntriesFor(target.id)).toHaveLength(0);
  });

  it('answers 409 CONFLICT when the new email belongs to someone else', async () => {
    const admin = await createAdmin();
    const first = await createTestUser();
    const second = await createTestUser();

    const response = await app.request('PATCH', `/api/users/${second.id}`, {
      token: admin.token,
      body: { email: first.email },
    });
    const error = expectApiError(response, 409, 'CONFLICT');
    expect(error.message).toContain('email');
  });

  it('answers 404 for an unknown user and 400 for an empty or invalid body', async () => {
    const admin = await createAdmin();
    const target = await createTestUser();

    expectApiError(
      await app.request('PATCH', '/api/users/2147483647', {
        token: admin.token,
        body: { fullName: 'Nobody' },
      }),
      404,
      'NOT_FOUND',
    );
    expectApiError(
      await app.request('PATCH', '/api/users/abc', {
        token: admin.token,
        body: { fullName: 'Nobody' },
      }),
      404,
      'NOT_FOUND',
    );
    expectApiError(
      await app.request('PATCH', `/api/users/${target.id}`, { token: admin.token, body: {} }),
      400,
      'VALIDATION_ERROR',
    );
    expectApiError(
      await app.request('PATCH', `/api/users/${target.id}`, {
        token: admin.token,
        body: { role: 'BOSS' },
      }),
      400,
      'VALIDATION_ERROR',
    );
  });

  it('ends the sessions of a user whose role changes', async () => {
    const admin = await createAdmin();
    const target = await createTestUser({ role: 'REQUESTER' });
    const { refreshToken } = await app.login(target.email, target.password);
    expect(refreshToken).toBeDefined();

    const response = await app.request('PATCH', `/api/users/${target.id}`, {
      token: admin.token,
      body: { role: 'SUPPORT' },
    });
    expect(response.status).toBe(200);
    expect(userSchema.parse(response.body).role).toBe('SUPPORT');

    expect(await prisma.refreshToken.count({ where: { userId: target.id, revokedAt: null } })).toBe(
      0,
    );
    const refresh = await app.request('POST', '/api/auth/refresh', { refreshToken });
    expectApiError(refresh, 401, 'UNAUTHENTICATED');
  });

  it('deactivates and reactivates a user, ending their sessions and logging both', async () => {
    const admin = await createAdmin();
    const target = await createTestUser({ role: 'SUPPORT' });
    const { refreshToken } = await app.login(target.email, target.password);

    const deactivate = await app.request('PATCH', `/api/users/${target.id}`, {
      token: admin.token,
      body: { isActive: false },
    });
    expect(deactivate.status).toBe(200);
    expect(userSchema.parse(deactivate.body).isActive).toBe(false);

    // Sessions are gone and logging in no longer works.
    expect(await prisma.refreshToken.count({ where: { userId: target.id, revokedAt: null } })).toBe(
      0,
    );
    expectApiError(
      await app.request('POST', '/api/auth/refresh', { refreshToken }),
      401,
      'UNAUTHENTICATED',
    );
    const blockedLogin = await app.login(target.email, target.password);
    expect(blockedLogin.response.status).toBe(401);

    const reactivate = await app.request('PATCH', `/api/users/${target.id}`, {
      token: admin.token,
      body: { isActive: true },
    });
    expect(userSchema.parse(reactivate.body).isActive).toBe(true);
    expect((await app.login(target.email, target.password)).response.status).toBe(200);

    const entries = await auditEntriesFor(target.id);
    expect(entries.map((entry) => entry.action)).toEqual(['USER_DEACTIVATED', 'USER_REACTIVATED']);
    expect(entries.every((entry) => entry.actorId === admin.id)).toBe(true);
  });

  it('logs a role change and a deactivation sent together as two entries', async () => {
    const admin = await createAdmin();
    const target = await createTestUser({ role: 'SUPPORT' });

    await app.request('PATCH', `/api/users/${target.id}`, {
      token: admin.token,
      body: { role: 'REQUESTER', isActive: false },
    });

    const entries = await auditEntriesFor(target.id);
    expect(entries.map((entry) => entry.action)).toEqual(['USER_UPDATED', 'USER_DEACTIVATED']);
    expect(entries[0]!.details).toEqual({ fields: ['role'] });
  });
});

describe('self-lockout guards', () => {
  it('stops an admin from changing their own role or deactivating themselves', async () => {
    // A second active admin exists, so only the self-protection can be what refuses this.
    const other = await createAdmin();
    const admin = await createAdmin();

    const demote = await app.request('PATCH', `/api/users/${admin.id}`, {
      token: admin.token,
      body: { role: 'SUPPORT' },
    });
    expect(expectApiError(demote, 409, 'CONFLICT').message).toContain('own role');

    const deactivate = await app.request('PATCH', `/api/users/${admin.id}`, {
      token: admin.token,
      body: { isActive: false },
    });
    expect(expectApiError(deactivate, 409, 'CONFLICT').message).toContain('own account');

    // Even together with an allowed change, nothing is applied.
    const mixed = await app.request('PATCH', `/api/users/${admin.id}`, {
      token: admin.token,
      body: { fullName: 'Renamed Admin', role: 'REQUESTER' },
    });
    expectApiError(mixed, 409, 'CONFLICT');

    const stored = await prisma.user.findUniqueOrThrow({ where: { id: admin.id } });
    expect(stored).toMatchObject({ role: 'ADMIN', isActive: true, fullName: 'Test Admin' });
    expect(other.id).not.toBe(admin.id);
  });

  it('lets an admin edit themselves in other ways', async () => {
    const admin = await createAdmin();

    const response = await app.request('PATCH', `/api/users/${admin.id}`, {
      token: admin.token,
      // The unchanged role is sent along, as an edit form would.
      body: { fullName: 'Renamed Admin', role: 'ADMIN', isActive: true },
    });
    expect(response.status).toBe(200);
    expect(userSchema.parse(response.body).fullName).toBe('Renamed Admin');
  });

  it('lets one admin change another admin', async () => {
    const admin = await createAdmin();
    const other = await createAdmin();

    const response = await app.request('PATCH', `/api/users/${other.id}`, {
      token: admin.token,
      body: { role: 'SUPPORT' },
    });
    expect(response.status).toBe(200);
  });
});

describe('last-admin guard', () => {
  /**
   * Makes `keepId` the only active admin while `run` executes, then switches the others
   * back on. The test database is shared with other test files, but none of them
   * checks the database for admins (their tokens work without a lookup).
   */
  async function withOnlyAdmin(keepId: number, run: () => Promise<void>) {
    const others = await prisma.user.findMany({
      where: { role: 'ADMIN', isActive: true, id: { not: keepId } },
      select: { id: true },
    });
    const ids = others.map((user) => user.id);

    await prisma.user.updateMany({ where: { id: { in: ids } }, data: { isActive: false } });
    try {
      await run();
    } finally {
      await prisma.user.updateMany({ where: { id: { in: ids } }, data: { isActive: true } });
    }
  }

  it('refuses to deactivate or demote the only active admin', async () => {
    const lastAdmin = await createAdmin();
    // Created first, so withOnlyAdmin switches it off. Its token still works, which is
    // how a request can come from "another admin" while no other admin is active.
    const actor = await createAdmin();

    await withOnlyAdmin(lastAdmin.id, async () => {
      const deactivate = await app.request('PATCH', `/api/users/${lastAdmin.id}`, {
        token: actor.token,
        body: { isActive: false },
      });
      expect(expectApiError(deactivate, 409, 'CONFLICT').message).toContain('last active admin');

      const demote = await app.request('PATCH', `/api/users/${lastAdmin.id}`, {
        token: actor.token,
        body: { role: 'SUPPORT' },
      });
      expectApiError(demote, 409, 'CONFLICT');

      const stored = await prisma.user.findUniqueOrThrow({ where: { id: lastAdmin.id } });
      expect(stored).toMatchObject({ role: 'ADMIN', isActive: true });

      // Changes that don't remove the admin are still fine.
      const rename = await app.request('PATCH', `/api/users/${lastAdmin.id}`, {
        token: actor.token,
        body: { fullName: 'Still Admin' },
      });
      expect(rename.status).toBe(200);
    });

    // With the other admins active again, the same request is allowed.
    const allowed = await app.request('PATCH', `/api/users/${lastAdmin.id}`, {
      token: actor.token,
      body: { isActive: false },
    });
    expect(allowed.status).toBe(200);
  });
});

describe('POST /api/users/:id/password-reset', () => {
  it('sets a new temporary password, forces a change and ends all sessions', async () => {
    const admin = await createAdmin();
    // Without two-factor login, so the logins below sign in straight away.
    const target = await createTestUser({ role: 'SUPPORT', twoFactor: false });
    const { refreshToken } = await app.login(target.email, target.password);

    const response = await app.request('POST', `/api/users/${target.id}/password-reset`, {
      token: admin.token,
    });
    expect(response.status).toBe(200);
    const { user, temporaryPassword } = temporaryPasswordResponseSchema.parse(response.body);
    expect(user).toMatchObject({ id: target.id, mustChangePassword: true });
    expect(passwordSchema.safeParse(temporaryPassword).success).toBe(true);

    // The old password and the old session are dead; the new password works but is temporary.
    expect((await app.login(target.email, DEFAULT_PASSWORD)).response.status).toBe(401);
    expectApiError(
      await app.request('POST', '/api/auth/refresh', { refreshToken }),
      401,
      'UNAUTHENTICATED',
    );

    const { response: loginResponse } = await app.login(target.email, temporaryPassword);
    expect(loginResponse.status).toBe(200);
    expect(authResponseSchema.parse(loginResponse.body).user.mustChangePassword).toBe(true);
  });

  it('forces a change even for a user who had already chosen their own password', async () => {
    const admin = await createAdmin();
    const target = await createTestUser({ mustChangePassword: false });

    await app.request('POST', `/api/users/${target.id}/password-reset`, { token: admin.token });

    const stored = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(stored.mustChangePassword).toBe(true);
  });

  it('writes an audit entry without the password', async () => {
    const admin = await createAdmin();
    const target = await createTestUser();

    const response = await app.request('POST', `/api/users/${target.id}/password-reset`, {
      token: admin.token,
    });
    const { temporaryPassword } = temporaryPasswordResponseSchema.parse(response.body);

    const entries = await auditEntriesFor(target.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actorId: admin.id, action: 'USER_PASSWORD_RESET' });
    expect(JSON.stringify(entries[0])).not.toContain(temporaryPassword);
  });

  it('answers 404 for an unknown user', async () => {
    const admin = await createAdmin();

    for (const id of ['2147483647', 'abc']) {
      const response = await app.request('POST', `/api/users/${id}/password-reset`, {
        token: admin.token,
      });
      expectApiError(response, 404, 'NOT_FOUND');
    }
  });
});

describe('presence in the list (F-27)', () => {
  // The list entry of one user, found by their unique email.
  async function entryOf(adminToken: string, email: string) {
    const response = await app.request('GET', `/api/users?q=${encodeURIComponent(email)}`, {
      token: adminToken,
    });
    expect(response.status).toBe(200);
    const page = pageSchema(userListItemSchema).parse(response.body);
    return page.items.find((item) => item.email === email)!;
  }

  it('says who has the app open right now, and when someone was last active', async () => {
    const admin = await createAdmin();
    // A requester: logs in with the password alone and may open the live stream at once.
    const target = await createTestUser();

    // Never logged in: offline, never active.
    expect(await entryOf(admin.token, target.email)).toMatchObject({
      isOnline: false,
      lastActiveAt: null,
    });

    // A login makes a session: that is when they were last active.
    const before = Date.now();
    await app.login(target.email, target.password);
    const afterLogin = await entryOf(admin.token, target.email);
    expect(afterLogin.isOnline).toBe(false);
    expect(Date.parse(afterLogin.lastActiveAt!)).toBeGreaterThanOrEqual(before - 1000);

    // The app open in a tab (its live stream): online, until the tab goes away.
    const controller = new AbortController();
    const stream = await fetch(`${app.baseUrl}/api/notifications/stream`, {
      headers: { Authorization: `Bearer ${target.token}` },
      signal: controller.signal,
    });
    expect(stream.status).toBe(200);
    await vi.waitFor(async () =>
      expect((await entryOf(admin.token, target.email)).isOnline).toBe(true),
    );
    controller.abort();
    await vi.waitFor(async () =>
      expect((await entryOf(admin.token, target.email)).isOnline).toBe(false),
    );
    closeAllStreams();
  });
});

describe('DELETE /api/users/:id/sessions (F-27)', () => {
  it('ends every session of the user: their refresh tokens stop working', async () => {
    const admin = await createAdmin();
    const target = await createTestUser({ role: 'SUPPORT', twoFactor: false });
    const first = await app.login(target.email, target.password);
    const second = await app.login(target.email, target.password);

    const response = await app.request('DELETE', `/api/users/${target.id}/sessions`, {
      token: admin.token,
    });
    expect(response.status).toBe(204);

    for (const { refreshToken } of [first, second]) {
      expectApiError(
        await app.request('POST', '/api/auth/refresh', { refreshToken }),
        401,
        'UNAUTHENTICATED',
      );
    }
    // Nothing else changed: they can simply log in again.
    expect((await app.login(target.email, target.password)).response.status).toBe(200);
  });

  it('writes an audit entry', async () => {
    const admin = await createAdmin();
    const target = await createTestUser();

    await app.request('DELETE', `/api/users/${target.id}/sessions`, { token: admin.token });

    const entries = await prisma.auditLog.findMany({
      where: { action: 'USER_SESSIONS_ENDED', entityId: target.id },
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actorId: admin.id, entityType: 'User' });
  });

  it("is not for one's own sessions, nor for anyone but admins", async () => {
    const admin = await createAdmin();
    expectApiError(
      await app.request('DELETE', `/api/users/${admin.id}/sessions`, { token: admin.token }),
      403,
      'FORBIDDEN',
    );

    const support = await createTestUser({ role: 'SUPPORT' });
    const target = await createTestUser();
    expectApiError(
      await app.request('DELETE', `/api/users/${target.id}/sessions`, { token: support.token }),
      403,
      'FORBIDDEN',
    );
    expectApiError(
      await app.request('DELETE', `/api/users/${target.id}/sessions`),
      401,
      'UNAUTHENTICATED',
    );
  });

  it('answers 404 for an unknown user', async () => {
    const admin = await createAdmin();
    expectApiError(
      await app.request('DELETE', '/api/users/999999999/sessions', { token: admin.token }),
      404,
      'NOT_FOUND',
    );
  });
});
