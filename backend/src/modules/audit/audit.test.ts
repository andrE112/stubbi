// Integration tests for the audit log (F-28): the real app on a random port against the
// test database. The filter tests use entries of their own in March 2001, where no other
// test's entries are.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLogEntrySchema, pageSchema } from '@stubbi/shared';
import type { AuditAction, AuditEntityType } from '@stubbi/shared';
import { prisma } from '../../db.ts';
import {
  cleanUpTestData,
  createTestCategory,
  createTestGroup,
  createTestUser,
  expectApiError,
  startTestServer,
} from '../../test-helpers.ts';
import { formatMinutes } from './audit.service.ts';

const app = startTestServer();
const entryIds: number[] = [];

type TestUser = Awaited<ReturnType<typeof createTestUser>>;
let ada: TestUser; // Admin
let sam: TestUser; // Support
const adasName = `Ada ${randomUUID()}`;
const samsName = `Sam ${randomUUID()}`;

beforeAll(async () => {
  ada = await createTestUser({ role: 'ADMIN', fullName: adasName });
  sam = await createTestUser({ role: 'SUPPORT', fullName: samsName });
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { id: { in: entryIds } } });
  await app.close();
  await cleanUpTestData();
});

/** Writes an entry straight into the database, on a day of March 2001. */
async function addEntry(entry: {
  day: string;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: number;
  actorId?: number | null;
  details?: object;
}) {
  const { day, actorId = ada.id, ...rest } = entry;
  const row = await prisma.auditLog.create({
    data: { ...rest, actorId, createdAt: new Date(`2001-03-${day}Z`) },
  });
  entryIds.push(row.id);
  return row.id;
}

async function getLog(query: string) {
  const response = await app.request('GET', `/api/audit-log${query}`, { token: ada.token });
  expect(response.status).toBe(200);
  return pageSchema(auditLogEntrySchema).parse(response.body);
}

/** The one entry with this ID, as the API shows it. */
async function getEntry(id: number) {
  const { items } = await getLog('?from=2001-03-01&to=2001-03-31&pageSize=100');
  return items.find((item) => item.id === id)!;
}

describe('GET /api/audit-log: who may read it', () => {
  it('refuses everyone but an admin', async () => {
    const rita = await createTestUser({ role: 'REQUESTER' });
    expectApiError(await app.request('GET', '/api/audit-log'), 401, 'UNAUTHENTICATED');
    for (const user of [rita, sam]) {
      expectApiError(
        await app.request('GET', '/api/audit-log', { token: user.token }),
        403,
        'FORBIDDEN',
      );
    }
  });

  it('has no way to change or delete an entry', async () => {
    const id = await addEntry({
      day: '30T10:00:00',
      action: 'TWO_FACTOR_ENABLED',
      entityType: 'User',
      entityId: ada.id,
    });
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      for (const path of ['/api/audit-log', `/api/audit-log/${id}`]) {
        const response = await app.request(method, path, { token: ada.token });
        expect(response.status).toBe(404);
      }
    }
    expect(await prisma.auditLog.count({ where: { id } })).toBe(1);
  });
});

describe('GET /api/audit-log: the list', () => {
  it('shows a change an admin has just made', async () => {
    const category = await createTestCategory();
    const name = `Renamed ${randomUUID()}`;
    await app.request('PATCH', `/api/categories/${category.id}`, {
      token: ada.token,
      body: { name },
    });

    const { items } = await getLog(`?q=${encodeURIComponent(adasName)}&pageSize=1`);
    expect(items[0]).toMatchObject({
      actor: { id: ada.id, fullName: adasName },
      action: 'CATEGORY_UPDATED',
      subject: { type: 'Category', id: category.id, name },
      note: 'Changed: name',
    });
  });

  it('filters by action, person and days, the newest first, in pages', async () => {
    const user = { entityType: 'User', entityId: sam.id } as const;
    const first = await addEntry({ day: '05T00:00:00', action: 'USER_DEACTIVATED', ...user });
    const second = await addEntry({ day: '06T23:59:59.999', action: 'USER_REACTIVATED', ...user });
    const third = await addEntry({
      day: '07T00:00:00',
      action: 'RECOVERY_CODE_USED',
      actorId: sam.id,
      ...user,
    });
    const ids = async (query: string) => (await getLog(query)).items.map((item) => item.id);

    expect(await ids('?from=2001-03-05&to=2001-03-07')).toEqual([third, second, first]);
    // Both days count in full: the last millisecond of the 6th is in, the 7th is not.
    expect(await ids('?from=2001-03-05&to=2001-03-06')).toEqual([second, first]);
    expect(await ids('?from=2001-03-05&to=2001-03-07&action=USER_DEACTIVATED')).toEqual([first]);
    // Who did it, by name in any case or by email; not whom it was done to.
    const upperCase = encodeURIComponent(samsName.toUpperCase());
    expect(await ids(`?from=2001-03-05&to=2001-03-07&q=${upperCase}`)).toEqual([third]);
    const samsEmail = encodeURIComponent(sam.email);
    expect(await ids(`?from=2001-03-05&to=2001-03-07&q=${samsEmail}`)).toEqual([third]);

    const days = '?from=2001-03-05&to=2001-03-07';
    expect(await ids(`${days}&order=asc`)).toEqual([first, second, third]);
    // Ada's two (the newest first), then Sam's.
    expect(await ids(`${days}&sort=actor&order=asc`)).toEqual([second, first, third]);
    expect(await ids(`${days}&sort=action&order=desc`)).toEqual([second, first, third]);

    const page = await getLog('?from=2001-03-05&to=2001-03-07&pageSize=2&page=2');
    expect(page).toMatchObject({ page: 2, pageSize: 2, total: 3 });
    expect(page.items.map((item) => item.id)).toEqual([first]);
  });

  it('refuses filters that make no sense', async () => {
    for (const query of [
      '?action=NOTHING',
      '?from=2001-02-30',
      '?from=2001-03-02&to=2001-03-01',
      '?sort=details',
      '?page=0',
      '?pageSize=101',
    ]) {
      const response = await app.request('GET', `/api/audit-log${query}`, { token: ada.token });
      expectApiError(response, 400, 'VALIDATION_ERROR');
    }
  });
});

describe('GET /api/audit-log: the details in words', () => {
  const day = '20T10:00:00';

  it('describes accounts, password links and group members', async () => {
    const group = await createTestGroup();
    const created = await addEntry({
      day,
      action: 'USER_CREATED',
      entityType: 'User',
      entityId: sam.id,
      details: { email: 'sam@example.com', role: 'SUPPORT' },
    });
    expect(await getEntry(created)).toMatchObject({
      subject: { type: 'User', id: sam.id, name: samsName },
      note: 'sam@example.com, Support',
    });

    const link = await addEntry({
      day,
      action: 'PASSWORD_SET_WITH_LINK',
      entityType: 'User',
      entityId: sam.id,
      details: { kind: 'ADMIN_RESET' },
    });
    expect((await getEntry(link)).note).toBe("After an admin's reset");

    const member = await addEntry({
      day,
      action: 'GROUP_MEMBER_ADDED',
      entityType: 'Group',
      entityId: group.id,
      details: { userId: sam.id, how: 'request' },
    });
    expect(await getEntry(member)).toMatchObject({
      subject: { type: 'Group', name: group.name },
      note: `${samsName} (asked to join)`,
    });
  });

  it('keeps the title of what was deleted, and entries whose people are gone', async () => {
    const ticket = await addEntry({
      day,
      action: 'TICKET_DELETED',
      entityType: 'Ticket',
      entityId: 999_999,
      actorId: null,
      details: { title: 'Printer jams' },
    });
    expect(await getEntry(ticket)).toMatchObject({
      actor: null,
      subject: { type: 'Ticket', id: 999_999, name: 'Printer jams' },
      note: null,
    });

    const user = await addEntry({
      day,
      action: 'USER_DEACTIVATED',
      entityType: 'User',
      entityId: 999_999_999,
    });
    expect((await getEntry(user)).subject.name).toBeNull();
  });

  it('says which SLA times changed', async () => {
    const urgent = { priority: 'URGENT', responseMinutes: 60, resolutionMinutes: 480 };
    const low = { priority: 'LOW', responseMinutes: 1440, resolutionMinutes: 7200 };
    const faster = { ...urgent, responseMinutes: 45 };
    const notes = [
      [{ before: [urgent, low], after: [faster, low] }, 'Urgent: first response 1 h → 45 min'],
      [{ before: [urgent, low], after: [urgent, low] }, 'Saved without changing a time'],
      [{ before: null, after: [urgent, low] }, 'Got times of its own'],
      [{ before: [urgent, low], after: null }, 'Back to the default times'],
    ] as const;
    for (const [details, note] of notes) {
      const id = await addEntry({
        day,
        action: 'SLA_TARGETS_UPDATED',
        entityType: 'SlaTarget',
        entityId: 0,
        details,
      });
      expect((await getEntry(id)).note).toBe(note);
    }
  });

  it('still shows an entry whose details it does not understand', async () => {
    const id = await addEntry({
      day,
      action: 'USER_UPDATED',
      entityType: 'User',
      entityId: sam.id,
      details: { fields: 'not a list' },
    });
    expect((await getEntry(id)).note).toBeNull();
  });

  it('writes times exactly', () => {
    expect([45, 60, 90, 480, 1440, 4320].map(formatMinutes)).toEqual([
      '45 min',
      '1 h',
      '90 min',
      '8 h',
      '1 day',
      '3 days',
    ]);
  });
});
