// Integration tests for /api/categories (F-05): the real app on a random port, called with
// fetch against the test database. Every test creates categories with unique names and
// the suite deletes them again afterwards.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { categorySchema } from '@stubbi/shared';
import { z } from 'zod';
import { prisma } from '../../db.ts';
import {
  cleanUpTestData,
  createTestUser,
  expectApiError,
  startTestServer,
  trackCategory,
} from '../../test-helpers.ts';

const app = startTestServer();

afterAll(async () => {
  await app.close();
  await cleanUpTestData();
});

/** A short random string that makes category names unique to one test run. */
function uniqueTag() {
  return randomUUID().replaceAll('-', '').slice(0, 10);
}

/** Inserts a category directly, so a test doesn't depend on the endpoint it isn't testing. */
async function createCategory(name: string, isActive = true) {
  const category = await prisma.category.create({ data: { name, isActive } });
  trackCategory(category.id);
  return category;
}

function auditEntriesFor(categoryId: number) {
  return prisma.auditLog.findMany({
    where: { entityType: 'Category', entityId: categoryId },
    orderBy: { id: 'asc' },
  });
}

describe('access control', () => {
  const tokens = {} as Record<string, string>;
  let categoryId: number;

  beforeAll(async () => {
    categoryId = (await createCategory(`Untouched ${uniqueTag()}`)).id;
    tokens.requester = (await createTestUser({ role: 'REQUESTER' })).token;
    tokens.support = (await createTestUser({ role: 'SUPPORT' })).token;
    tokens.requesterMustChange = (
      await createTestUser({ role: 'REQUESTER', mustChangePassword: true })
    ).token;
    tokens.adminMustChange = (
      await createTestUser({ role: 'ADMIN', mustChangePassword: true })
    ).token;
  });

  it('GET needs a login', async () => {
    expectApiError(await app.request('GET', '/api/categories'), 401, 'UNAUTHENTICATED');
  });

  it('GET answers PASSWORD_CHANGE_REQUIRED while the temporary password is in use', async () => {
    for (const token of [tokens.requesterMustChange, tokens.adminMustChange]) {
      const response = await app.request('GET', '/api/categories', { token });
      expectApiError(response, 403, 'PASSWORD_CHANGE_REQUIRED');
    }
  });

  it('POST and PATCH need a login', async () => {
    const create = await app.request('POST', '/api/categories', { body: { name: 'Anonymous' } });
    expectApiError(create, 401, 'UNAUTHENTICATED');
    const update = await app.request('PATCH', `/api/categories/${categoryId}`, {
      body: { name: 'Anonymous' },
    });
    expectApiError(update, 401, 'UNAUTHENTICATED');
  });

  it('POST and PATCH are forbidden for requesters and support', async () => {
    for (const token of [tokens.requester, tokens.support]) {
      const create = await app.request('POST', '/api/categories', {
        token,
        body: { name: `Not Allowed ${uniqueTag()}` },
      });
      expectApiError(create, 403, 'FORBIDDEN');

      const update = await app.request('PATCH', `/api/categories/${categoryId}`, {
        token,
        body: { name: 'Not Allowed Either' },
      });
      expectApiError(update, 403, 'FORBIDDEN');
    }
  });

  it('POST and PATCH answer PASSWORD_CHANGE_REQUIRED while the temporary password is in use', async () => {
    for (const token of [tokens.requesterMustChange, tokens.adminMustChange]) {
      const create = await app.request('POST', '/api/categories', {
        token,
        body: { name: `Not Yet ${uniqueTag()}` },
      });
      expectApiError(create, 403, 'PASSWORD_CHANGE_REQUIRED');

      const update = await app.request('PATCH', `/api/categories/${categoryId}`, {
        token,
        body: { name: 'Not Yet Either' },
      });
      expectApiError(update, 403, 'PASSWORD_CHANGE_REQUIRED');
    }
  });

  it('changed nothing in any of those requests', async () => {
    const category = await prisma.category.findUniqueOrThrow({ where: { id: categoryId } });
    expect(category.name).toMatch(/^Untouched /);
    expect(await auditEntriesFor(categoryId)).toHaveLength(0);
  });
});

describe('GET /api/categories', () => {
  const tag = uniqueTag();
  let admin: Awaited<ReturnType<typeof createTestUser>>;
  let support: Awaited<ReturnType<typeof createTestUser>>;
  let requester: Awaited<ReturnType<typeof createTestUser>>;

  beforeAll(async () => {
    admin = await createTestUser({ role: 'ADMIN' });
    support = await createTestUser({ role: 'SUPPORT' });
    requester = await createTestUser({ role: 'REQUESTER' });

    // Created out of order on purpose: the list must sort them by name.
    await createCategory(`${tag} C active`);
    await createCategory(`${tag} A active`);
    await createCategory(`${tag} B inactive`, false);
  });

  /** Lists categories as this user and returns the names of this test's own categories. */
  async function namesSeenBy(token: string, query = '') {
    const response = await app.request('GET', `/api/categories${query}`, { token });
    expect(response.status).toBe(200);
    // A plain array, not a page.
    const categories = z.array(categorySchema).parse(response.body);
    return categories.map((category) => category.name).filter((name) => name.startsWith(tag));
  }

  it('shows requesters and support only active categories, sorted by name', async () => {
    const expected = [`${tag} A active`, `${tag} C active`];

    expect(await namesSeenBy(requester.token)).toEqual(expected);
    expect(await namesSeenBy(support.token)).toEqual(expected);
  });

  it('shows an admin the active categories by default', async () => {
    expect(await namesSeenBy(admin.token)).toEqual([`${tag} A active`, `${tag} C active`]);
    expect(await namesSeenBy(admin.token, '?includeInactive=false')).toEqual([
      `${tag} A active`,
      `${tag} C active`,
    ]);
  });

  it('shows an admin and support the inactive categories too with includeInactive=true', async () => {
    const all = [`${tag} A active`, `${tag} B inactive`, `${tag} C active`];

    expect(await namesSeenBy(admin.token, '?includeInactive=true')).toEqual(all);
    // Support filters the ticket list by category, also by one that was deactivated.
    expect(await namesSeenBy(support.token, '?includeInactive=true')).toEqual(all);
  });

  it('ignores includeInactive for requesters', async () => {
    expect(await namesSeenBy(requester.token, '?includeInactive=true')).toEqual([
      `${tag} A active`,
      `${tag} C active`,
    ]);
  });

  it('rejects an invalid includeInactive with 400', async () => {
    const response = await app.request('GET', '/api/categories?includeInactive=maybe', {
      token: admin.token,
    });
    expectApiError(response, 400, 'VALIDATION_ERROR');
  });
});

describe('POST /api/categories', () => {
  it('creates a category, trims its name and writes an audit entry', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const name = `Created ${uniqueTag()}`;

    const response = await app.request('POST', '/api/categories', {
      token: admin.token,
      body: { name: `  ${name} ` },
    });
    expect(response.status).toBe(201);
    const category = categorySchema.parse(response.body);
    trackCategory(category.id);
    expect(category).toMatchObject({ name, isActive: true });

    const entries = await auditEntriesFor(category.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actorId: admin.id,
      action: 'CATEGORY_CREATED',
      entityType: 'Category',
      entityId: category.id,
      details: { name },
    });
  });

  it('answers 409 CONFLICT for a name that is already used', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const existing = await createCategory(`Taken ${uniqueTag()}`);

    const response = await app.request('POST', '/api/categories', {
      token: admin.token,
      body: { name: existing.name },
    });
    const error = expectApiError(response, 409, 'CONFLICT');
    expect(error.message).toContain('name');
  });

  it('answers 409 CONFLICT for a name that differs only in upper/lower case', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const existing = await createCategory(`Casing ${uniqueTag()}`);

    const response = await app.request('POST', '/api/categories', {
      token: admin.token,
      body: { name: existing.name.toUpperCase() },
    });

    expectApiError(response, 409, 'CONFLICT');
  });

  it('rejects an invalid name with 400', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });

    for (const body of [{}, { name: 'x' }, { name: '   ' }, { name: 'x'.repeat(51) }]) {
      const response = await app.request('POST', '/api/categories', { token: admin.token, body });
      expectApiError(response, 400, 'VALIDATION_ERROR');
    }
  });
});

describe('PATCH /api/categories/:id', () => {
  it('renames a category and writes an audit entry', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const category = await createCategory(`Old ${uniqueTag()}`);
    const newName = `New ${uniqueTag()}`;

    const response = await app.request('PATCH', `/api/categories/${category.id}`, {
      token: admin.token,
      body: { name: newName },
    });
    expect(response.status).toBe(200);
    expect(categorySchema.parse(response.body)).toEqual({
      id: category.id,
      name: newName,
      isActive: true,
      team: null,
    });

    const entries = await auditEntriesFor(category.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actorId: admin.id,
      action: 'CATEGORY_UPDATED',
      details: { fields: ['name'] },
    });
  });

  it('deactivates and reactivates a category', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const requester = await createTestUser({ role: 'REQUESTER' });
    const category = await createCategory(`Toggle ${uniqueTag()}`);

    const deactivate = await app.request('PATCH', `/api/categories/${category.id}`, {
      token: admin.token,
      body: { isActive: false },
    });
    expect(categorySchema.parse(deactivate.body).isActive).toBe(false);

    // Requesters can no longer choose it.
    const listed = await app.request('GET', '/api/categories', { token: requester.token });
    const names = z
      .array(categorySchema)
      .parse(listed.body)
      .map((c) => c.name);
    expect(names).not.toContain(category.name);

    const reactivate = await app.request('PATCH', `/api/categories/${category.id}`, {
      token: admin.token,
      body: { isActive: true },
    });
    expect(categorySchema.parse(reactivate.body).isActive).toBe(true);

    const entries = await auditEntriesFor(category.id);
    expect(entries.map((entry) => entry.action)).toEqual(['CATEGORY_UPDATED', 'CATEGORY_UPDATED']);
    expect(entries[0]!.details).toEqual({ fields: ['isActive'] });
  });

  it('changes both fields in one request', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const category = await createCategory(`Both ${uniqueTag()}`);
    const newName = `Renamed ${uniqueTag()}`;

    const response = await app.request('PATCH', `/api/categories/${category.id}`, {
      token: admin.token,
      body: { name: newName, isActive: false },
    });
    expect(categorySchema.parse(response.body)).toEqual({
      id: category.id,
      name: newName,
      isActive: false,
      team: null,
    });
    expect((await auditEntriesFor(category.id))[0]!.details).toEqual({
      fields: ['name', 'isActive'],
    });
  });

  it('does nothing, and logs nothing, when the values are unchanged', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const category = await createCategory(`Same ${uniqueTag()}`);

    const response = await app.request('PATCH', `/api/categories/${category.id}`, {
      token: admin.token,
      body: { name: category.name, isActive: true },
    });
    expect(response.status).toBe(200);
    expect(await auditEntriesFor(category.id)).toHaveLength(0);
  });

  it('answers 409 CONFLICT when the new name belongs to another category', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const first = await createCategory(`First ${uniqueTag()}`);
    const second = await createCategory(`Second ${uniqueTag()}`);

    const response = await app.request('PATCH', `/api/categories/${second.id}`, {
      token: admin.token,
      body: { name: first.name },
    });
    expectApiError(response, 409, 'CONFLICT');

    const stored = await prisma.category.findUniqueOrThrow({ where: { id: second.id } });
    expect(stored.name).toBe(second.name);
  });

  it('answers 404 for an unknown or malformed ID', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });

    for (const id of ['2147483647', '99999999999', '0', '-1', 'abc']) {
      const response = await app.request('PATCH', `/api/categories/${id}`, {
        token: admin.token,
        body: { name: 'Nobody' },
      });
      expectApiError(response, 404, 'NOT_FOUND');
    }
  });

  it('rejects an empty or invalid body with 400', async () => {
    const admin = await createTestUser({ role: 'ADMIN' });
    const category = await createCategory(`Valid ${uniqueTag()}`);

    for (const body of [{}, { name: 'x' }, { isActive: 'yes' }]) {
      const response = await app.request('PATCH', `/api/categories/${category.id}`, {
        token: admin.token,
        body,
      });
      expectApiError(response, 400, 'VALIDATION_ERROR');
    }
  });
});
