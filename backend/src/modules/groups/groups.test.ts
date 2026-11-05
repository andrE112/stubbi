// Integration tests for /api/groups (F-20): the real app on a random port, called with fetch
// against the test database. Every test makes its own groups with unique names, and the
// suite deletes them (and the test users) afterwards.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { groupOptionSchema, groupSchema, type Group } from '@stubbi/shared';
import { z } from 'zod';
import { prisma } from '../../db.ts';
import {
  cleanUpTestData,
  createTestGroup,
  createTestUser,
  expectApiError,
  startTestServer,
  trackGroup,
  type TestResponse,
} from '../../test-helpers.ts';

const app = startTestServer();

afterAll(async () => {
  await app.close();
  await cleanUpTestData();
});

type TestUser = Awaited<ReturnType<typeof createTestUser>>;

// People shared by all tests in this file. Their names decide the order of members.
let admin: TestUser;
let support: TestUser;
let otherSupport: TestUser;
let thirdSupport: TestUser;
let requester: TestUser;

beforeAll(async () => {
  admin = await createTestUser({ role: 'ADMIN', fullName: 'Ada Admin' });
  support = await createTestUser({ role: 'SUPPORT', fullName: 'Sam Support' });
  otherSupport = await createTestUser({ role: 'SUPPORT', fullName: 'Sue Support' });
  thirdSupport = await createTestUser({ role: 'SUPPORT', fullName: 'Bea Backup' });
  requester = await createTestUser({ role: 'REQUESTER', fullName: 'Rita Requester' });
});

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function uniqueTag() {
  return randomUUID().replaceAll('-', '').slice(0, 10);
}

/** Calls the API as the given user. */
function call(user: TestUser, method: string, path: string, body?: unknown) {
  return app.request(method, path, { token: user.token, body });
}

/** Asserts a 200 or 201 answer and returns the parsed group. */
function expectGroup(response: TestResponse, status = 200): Group {
  expect(response.status).toBe(status);
  return groupSchema.parse(response.body);
}

/** The group as GET /api/groups shows it to `user`. */
async function seenBy(user: TestUser, groupId: number): Promise<Group> {
  const response = await call(user, 'GET', '/api/groups');
  expect(response.status).toBe(200);
  const group = z
    .array(groupSchema)
    .parse(response.body)
    .find((candidate) => candidate.id === groupId);
  if (!group) throw new Error(`group ${groupId} is not in the list`);
  return group;
}

/** A group made straight in the database, so a test doesn't depend on the endpoint it isn't testing. */
function makeGroup(memberIds: number[] = [], isActive = true) {
  return createTestGroup({ memberIds, isActive, name: `Test group ${uniqueTag()}` });
}

function memberIdsOf(group: Group) {
  return group.members.map((member) => member.id);
}

function auditEntriesFor(groupId: number) {
  return prisma.auditLog.findMany({
    where: { entityType: 'Group', entityId: groupId },
    orderBy: { id: 'asc' },
  });
}

function requestToJoin(user: TestUser, groupId: number) {
  return call(user, 'POST', `/api/groups/${groupId}/join-requests`);
}

/** The id of `user`'s open request for the group, read from the database. */
async function openRequestId(groupId: number, userId: number) {
  const request = await prisma.groupJoinRequest.findUnique({
    where: { groupId_userId: { groupId, userId } },
  });
  return request?.id;
}

// ---------------------------------------------------------------------------

describe('access control', () => {
  let groupId: number;

  beforeAll(async () => {
    groupId = (await makeGroup([support.id])).id;
  });

  /** Every endpoint, with a body where it needs one. */
  const endpoints = (id: number | string, other: number | string = 1) =>
    [
      ['GET', '/api/groups', undefined],
      ['GET', '/api/groups/options', undefined],
      ['POST', '/api/groups', { name: `Never ${uniqueTag()}` }],
      ['PATCH', `/api/groups/${id}`, { name: `Never ${uniqueTag()}` }],
      ['POST', `/api/groups/${id}/members`, { userId: support.id }],
      ['DELETE', `/api/groups/${id}/members/${other}`, undefined],
      ['POST', `/api/groups/${id}/join-requests`, undefined],
      ['POST', `/api/groups/${id}/join-requests/${other}/accept`, undefined],
      ['DELETE', `/api/groups/${id}/join-requests/${other}`, undefined],
    ] as const;

  it('answers 401 without a token', async () => {
    for (const [method, path, body] of endpoints(groupId)) {
      expectApiError(await app.request(method, path, { body }), 401, 'UNAUTHENTICATED');
    }
  });

  it('answers PASSWORD_CHANGE_REQUIRED while the temporary password is in use', async () => {
    const user = await createTestUser({ role: 'ADMIN', mustChangePassword: true });
    for (const [method, path, body] of endpoints(groupId)) {
      expectApiError(await call(user, method, path, body), 403, 'PASSWORD_CHANGE_REQUIRED');
    }
  });

  it('lets requesters only read the active group names', async () => {
    for (const [method, path, body] of endpoints(groupId, support.id)) {
      if (path === '/api/groups/options') continue;
      expectApiError(await call(requester, method, path, body), 403, 'FORBIDDEN');
    }
    const options = await call(requester, 'GET', '/api/groups/options');
    expect(options.status).toBe(200);
  });

  it('keeps creating and editing groups for admins', async () => {
    expectApiError(
      await call(support, 'POST', '/api/groups', { name: `Not mine ${uniqueTag()}` }),
      403,
      'FORBIDDEN',
    );
    // Not even a member may rename or deactivate the group.
    expectApiError(
      await call(support, 'PATCH', `/api/groups/${groupId}`, { isActive: false }),
      403,
      'FORBIDDEN',
    );
  });

  it('answers 404 for a group that does not exist, or an id that is none', async () => {
    for (const id of [2_000_000_000, 'abc', 0]) {
      for (const [method, path, body] of endpoints(id, support.id)) {
        if (!path.includes(String(id)) || path === '/api/groups') continue;
        expectApiError(await call(admin, method, path, body), 404, 'NOT_FOUND');
      }
    }
  });

  it('changed nothing in any of those requests', async () => {
    const group = await seenBy(admin, groupId);
    expect(group.isActive).toBe(true);
    expect(memberIdsOf(group)).toEqual([support.id]);
    expect(await auditEntriesFor(groupId)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------

describe('GET /api/groups', () => {
  const tag = uniqueTag();
  let bravo: number;
  let alpha: number;
  let charlie: number;

  beforeAll(async () => {
    // Made out of order; Charlie is deactivated.
    bravo = (await createTestGroup({ name: `${tag} Bravo` })).id;
    alpha = (
      await createTestGroup({
        name: `${tag} Alpha`,
        memberIds: [support.id, thirdSupport.id, admin.id],
      })
    ).id;
    charlie = (
      await createTestGroup({ name: `${tag} Charlie`, memberIds: [support.id], isActive: false })
    ).id;
  });

  it('returns every group sorted by name, deactivated ones too, members sorted by name', async () => {
    const response = await call(support, 'GET', '/api/groups');
    expect(response.status).toBe(200);
    const mine = z
      .array(groupSchema)
      .parse(response.body)
      .filter((group) => group.name.startsWith(tag));
    expect(mine.map((group) => group.id)).toEqual([alpha, bravo, charlie]);
    expect(mine.map((group) => group.isActive)).toEqual([true, true, false]);

    // Only id and full name, never an email.
    expect(mine[0]!.members).toEqual([
      { id: admin.id, fullName: 'Ada Admin' },
      { id: thirdSupport.id, fullName: 'Bea Backup' },
      { id: support.id, fullName: 'Sam Support' },
    ]);
  });

  it("works out each person's actions from their role and membership", async () => {
    // A member of an active group.
    expect((await seenBy(support, alpha)).actions).toEqual({
      canEdit: false,
      canAddMembers: true,
      canRemoveMembers: false,
      canLeave: true,
      canRequestToJoin: false,
      canWithdrawRequest: false,
      canAnswerRequests: true,
    });
    // A member of a deactivated group can only leave (and answer old requests: none are left).
    expect((await seenBy(support, charlie)).actions).toEqual({
      canEdit: false,
      canAddMembers: false,
      canRemoveMembers: false,
      canLeave: true,
      canRequestToJoin: false,
      canWithdrawRequest: false,
      canAnswerRequests: true,
    });
    // Someone who isn't a member may ask to join an active group, not a deactivated one.
    expect((await seenBy(otherSupport, bravo)).actions).toEqual({
      canEdit: false,
      canAddMembers: false,
      canRemoveMembers: false,
      canLeave: false,
      canRequestToJoin: true,
      canWithdrawRequest: false,
      canAnswerRequests: false,
    });
    expect((await seenBy(otherSupport, charlie)).actions.canRequestToJoin).toBe(false);
    // An admin may do everything with any group except leave one they aren't in.
    expect((await seenBy(admin, bravo)).actions).toEqual({
      canEdit: true,
      canAddMembers: true,
      canRemoveMembers: true,
      canLeave: false,
      canRequestToJoin: true,
      canWithdrawRequest: false,
      canAnswerRequests: true,
    });
    expect((await seenBy(admin, charlie)).actions.canAddMembers).toBe(true);
  });

  it('shows open requests oldest first, only to those who may answer them', async () => {
    const group = await makeGroup([support.id]);
    expectGroup(await requestToJoin(otherSupport, group.id), 201);
    expectGroup(await requestToJoin(thirdSupport, group.id), 201);
    const first = await openRequestId(group.id, otherSupport.id);
    const second = await openRequestId(group.id, thirdSupport.id);

    for (const user of [support, admin]) {
      const seen = await seenBy(user, group.id);
      expect(seen.joinRequests.map((request) => request.id)).toEqual([first, second]);
      expect(seen.joinRequests[0]).toEqual({
        id: first,
        user: { id: otherSupport.id, fullName: 'Sue Support' },
        createdAt: expect.any(String),
      });
      expect(seen.myJoinRequestId).toBeNull();
    }

    // The person asking sees only their own request, by its id.
    const asker = await seenBy(otherSupport, group.id);
    expect(asker.joinRequests).toEqual([]);
    expect(asker.myJoinRequestId).toBe(first);
    expect(asker.actions).toMatchObject({ canRequestToJoin: false, canWithdrawRequest: true });
  });
});

// ---------------------------------------------------------------------------

describe('GET /api/groups/options', () => {
  it('lists the active groups as id and name, sorted by name', async () => {
    const tag = uniqueTag();
    const second = await createTestGroup({ name: `${tag} b`, memberIds: [support.id] });
    const first = await createTestGroup({ name: `${tag} a` });
    await createTestGroup({ name: `${tag} c`, isActive: false });

    const response = await call(requester, 'GET', '/api/groups/options');
    expect(response.status).toBe(200);
    const options = z.array(groupOptionSchema).parse(response.body);
    // Nothing but id and name.
    expect(options.filter((option) => option.name.startsWith(tag))).toEqual([
      { id: first.id, name: first.name },
      { id: second.id, name: second.name },
    ]);
    expect(Object.keys(options[0]!).sort()).toEqual(['id', 'name']);
  });
});

// ---------------------------------------------------------------------------

describe('POST /api/groups', () => {
  it('creates a group with no members and records it', async () => {
    const name = `Network team ${uniqueTag()}`;
    const group = expectGroup(
      await call(admin, 'POST', '/api/groups', { name: `  ${name}  ` }),
      201,
    );
    trackGroup(group.id);

    expect(group).toMatchObject({
      name,
      isActive: true,
      members: [],
      joinRequests: [],
      myJoinRequestId: null,
    });
    expect(group.actions.canEdit).toBe(true);

    const audit = await auditEntriesFor(group.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'GROUP_CREATED',
      actorId: admin.id,
      details: { name },
    });
  });

  it('refuses a name that is taken, ignoring upper and lower case', async () => {
    const existing = await makeGroup();
    for (const name of [existing.name, existing.name.toUpperCase()]) {
      const error = expectApiError(
        await call(admin, 'POST', '/api/groups', { name }),
        409,
        'CONFLICT',
      );
      expect(error.message).toBe('A group with this name already exists.');
    }
  });

  it('validates the name', async () => {
    for (const body of [{}, { name: '' }, { name: ' x ' }, { name: 'x'.repeat(51) }, { name: 3 }]) {
      const error = expectApiError(
        await call(admin, 'POST', '/api/groups', body),
        400,
        'VALIDATION_ERROR',
      );
      expect(error.details?.[0]?.path).toBe('name');
    }
  });
});

// ---------------------------------------------------------------------------

describe('PATCH /api/groups/:id', () => {
  const patch = (id: number, body: unknown) => call(admin, 'PATCH', `/api/groups/${id}`, body);

  it('renames a group and records which fields changed', async () => {
    const group = await makeGroup();
    const name = `Renamed ${uniqueTag()}`;
    const renamed = expectGroup(await patch(group.id, { name }));
    expect(renamed.name).toBe(name);

    const audit = await auditEntriesFor(group.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'GROUP_UPDATED', details: { fields: ['name'] } });
  });

  it('saves nothing when nothing changed', async () => {
    const group = await makeGroup();
    const same = expectGroup(await patch(group.id, { name: group.name, isActive: true }));
    expect(same.name).toBe(group.name);
    expect(await auditEntriesFor(group.id)).toHaveLength(0);
  });

  it("refuses another group's name, but allows changing the case of its own", async () => {
    const group = await makeGroup();
    const other = await makeGroup();
    expectApiError(await patch(group.id, { name: other.name.toUpperCase() }), 409, 'CONFLICT');

    const recased = expectGroup(await patch(group.id, { name: group.name.toUpperCase() }));
    expect(recased.name).toBe(group.name.toUpperCase());
  });

  it('deactivating drops the open requests; members and tickets stay', async () => {
    const group = await makeGroup([support.id]);
    expectGroup(await requestToJoin(otherSupport, group.id), 201);
    expectGroup(await requestToJoin(thirdSupport, group.id), 201);

    const deactivated = expectGroup(await patch(group.id, { isActive: false }));
    expect(deactivated.isActive).toBe(false);
    expect(deactivated.joinRequests).toEqual([]);
    expect(memberIdsOf(deactivated)).toEqual([support.id]);
    expect(await prisma.groupJoinRequest.count({ where: { groupId: group.id } })).toBe(0);

    // Nobody can ask to join it now; reactivating doesn't bring the requests back.
    expectApiError(await requestToJoin(otherSupport, group.id), 409, 'CONFLICT');
    const reactivated = expectGroup(await patch(group.id, { isActive: true }));
    expect(reactivated.isActive).toBe(true);
    expect(reactivated.joinRequests).toEqual([]);

    const audit = await auditEntriesFor(group.id);
    expect(audit.map((entry) => entry.details)).toEqual([
      { fields: ['isActive'] },
      { fields: ['isActive'] },
    ]);
  });

  it('validates the body', async () => {
    const group = await makeGroup();
    for (const body of [{}, { name: 'x' }, { isActive: 'no' }]) {
      expectApiError(await patch(group.id, body), 400, 'VALIDATION_ERROR');
    }
  });
});

// ---------------------------------------------------------------------------

describe('POST /api/groups/:id/members', () => {
  const add = (user: TestUser, groupId: number, userId: unknown) =>
    call(user, 'POST', `/api/groups/${groupId}/members`, { userId });

  it('lets an admin add anyone, also to a deactivated group, and records it', async () => {
    const group = await makeGroup([], false);
    const updated = expectGroup(await add(admin, group.id, support.id));
    expect(memberIdsOf(updated)).toEqual([support.id]);

    const audit = await auditEntriesFor(group.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'GROUP_MEMBER_ADDED',
      actorId: admin.id,
      details: { userId: support.id, how: 'added' },
    });
  });

  it('lets a member add people to an active group, and answers their open request with it', async () => {
    const group = await makeGroup([support.id]);
    expectGroup(await requestToJoin(otherSupport, group.id), 201);

    const updated = expectGroup(await add(support, group.id, otherSupport.id));
    // Sorted by name: Sam before Sue.
    expect(memberIdsOf(updated)).toEqual([support.id, otherSupport.id]);
    expect(updated.joinRequests).toEqual([]);
    expect(await openRequestId(group.id, otherSupport.id)).toBeUndefined();

    // An admin may be a member too.
    expect(memberIdsOf(expectGroup(await add(support, group.id, admin.id)))).toEqual([
      admin.id,
      support.id,
      otherSupport.id,
    ]);
  });

  it('refuses people who are not members, and members of a deactivated group', async () => {
    const group = await makeGroup([support.id]);
    expectApiError(await add(otherSupport, group.id, otherSupport.id), 403, 'FORBIDDEN');

    const inactive = await makeGroup([support.id], false);
    expectApiError(await add(support, inactive.id, otherSupport.id), 403, 'FORBIDDEN');
    expect(await prisma.groupMember.count({ where: { groupId: inactive.id } })).toBe(1);
  });

  it('only adds active Support and Admin users', async () => {
    const group = await makeGroup();
    const inactive = await createTestUser({ role: 'SUPPORT', isActive: false });
    for (const userId of [requester.id, inactive.id, 2_000_000_000]) {
      const error = expectApiError(await add(admin, group.id, userId), 400, 'VALIDATION_ERROR');
      expect(error.details).toEqual([
        { path: 'userId', message: 'Choose an active Support or Admin user.' },
      ]);
    }
    for (const userId of [undefined, 'x', 0]) {
      expectApiError(await add(admin, group.id, userId), 400, 'VALIDATION_ERROR');
    }
    expect(await auditEntriesFor(group.id)).toHaveLength(0);
  });

  it('answers 409 for someone who is already a member', async () => {
    const group = await makeGroup([support.id]);
    expectApiError(await add(admin, group.id, support.id), 409, 'CONFLICT');
  });
});

// ---------------------------------------------------------------------------

describe('DELETE /api/groups/:id/members/:userId', () => {
  const remove = (user: TestUser, groupId: number, userId: number) =>
    call(user, 'DELETE', `/api/groups/${groupId}/members/${userId}`);

  it('lets an admin remove anyone, and records it', async () => {
    const group = await makeGroup([support.id, otherSupport.id]);
    const updated = expectGroup(await remove(admin, group.id, support.id));
    expect(memberIdsOf(updated)).toEqual([otherSupport.id]);

    const audit = await auditEntriesFor(group.id);
    expect(audit[0]).toMatchObject({
      action: 'GROUP_MEMBER_REMOVED',
      actorId: admin.id,
      details: { userId: support.id, how: 'removed' },
    });
  });

  it('lets a member leave, also a deactivated group', async () => {
    for (const isActive of [true, false]) {
      const group = await makeGroup([support.id, otherSupport.id], isActive);
      const updated = expectGroup(await remove(support, group.id, support.id));
      expect(memberIdsOf(updated)).toEqual([otherSupport.id]);
      expect(updated.actions.canLeave).toBe(false);

      const audit = await auditEntriesFor(group.id);
      expect(audit[0]).toMatchObject({
        action: 'GROUP_MEMBER_REMOVED',
        actorId: support.id,
        details: { userId: support.id, how: 'left' },
      });
    }
  });

  it('refuses a member removing somebody else', async () => {
    const group = await makeGroup([support.id, otherSupport.id]);
    expectApiError(await remove(support, group.id, otherSupport.id), 403, 'FORBIDDEN');
    expectApiError(await remove(thirdSupport, group.id, otherSupport.id), 403, 'FORBIDDEN');
    expect(await prisma.groupMember.count({ where: { groupId: group.id } })).toBe(2);
  });

  it('answers 404 for someone who is not a member', async () => {
    const group = await makeGroup([support.id]);
    expectApiError(await remove(admin, group.id, otherSupport.id), 404, 'NOT_FOUND');
    expectApiError(await remove(otherSupport, group.id, otherSupport.id), 404, 'NOT_FOUND');
    expectApiError(await remove(admin, group.id, 2_000_000_000), 404, 'NOT_FOUND');
    expect(await auditEntriesFor(group.id)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------

describe('POST /api/groups/:id/join-requests', () => {
  it('records an open request and answers 201', async () => {
    const group = await makeGroup([support.id]);
    const asked = expectGroup(await requestToJoin(otherSupport, group.id), 201);
    const id = await openRequestId(group.id, otherSupport.id);
    expect(id).toBeDefined();
    expect(asked.myJoinRequestId).toBe(id);
    expect(asked.actions).toMatchObject({ canRequestToJoin: false, canWithdrawRequest: true });
    // A request is not a membership change, so the audit log stays empty.
    expect(await auditEntriesFor(group.id)).toHaveLength(0);
  });

  it('answers 409 for a member, a deactivated group and a second request', async () => {
    const group = await makeGroup([support.id]);
    const member = expectApiError(await requestToJoin(support, group.id), 409, 'CONFLICT');
    expect(member.message).toBe('You are already a member of this group.');

    const inactive = await makeGroup([], false);
    expectApiError(await requestToJoin(otherSupport, inactive.id), 409, 'CONFLICT');

    expectGroup(await requestToJoin(otherSupport, group.id), 201);
    expectApiError(await requestToJoin(otherSupport, group.id), 409, 'CONFLICT');
    expect(await prisma.groupJoinRequest.count({ where: { groupId: group.id } })).toBe(1);
  });

  it('lets exactly one of two simultaneous requests win', async () => {
    const group = await makeGroup();
    const responses = await Promise.all([
      requestToJoin(otherSupport, group.id),
      requestToJoin(otherSupport, group.id),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await prisma.groupJoinRequest.count({ where: { groupId: group.id } })).toBe(1);
  });
});

// ---------------------------------------------------------------------------

describe('POST /api/groups/:id/join-requests/:requestId/accept', () => {
  const accept = (user: TestUser, groupId: number, requestId: number | undefined) =>
    call(user, 'POST', `/api/groups/${groupId}/join-requests/${requestId}/accept`);

  it('lets a member or an admin accept: the person joins and the request is gone', async () => {
    for (const answerer of [support, admin]) {
      const group = await makeGroup([support.id]);
      expectGroup(await requestToJoin(otherSupport, group.id), 201);
      const requestId = await openRequestId(group.id, otherSupport.id);

      const accepted = expectGroup(await accept(answerer, group.id, requestId));
      expect(memberIdsOf(accepted)).toEqual([support.id, otherSupport.id]);
      expect(accepted.joinRequests).toEqual([]);
      expect(await openRequestId(group.id, otherSupport.id)).toBeUndefined();

      const audit = await auditEntriesFor(group.id);
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        action: 'GROUP_MEMBER_ADDED',
        actorId: answerer.id,
        details: { userId: otherSupport.id, how: 'request' },
      });

      // Answered once: a second accept finds nothing.
      expectApiError(await accept(answerer, group.id, requestId), 404, 'NOT_FOUND');
    }
  });

  it('refuses everyone else, the person asking too', async () => {
    const group = await makeGroup([support.id]);
    expectGroup(await requestToJoin(otherSupport, group.id), 201);
    const requestId = await openRequestId(group.id, otherSupport.id);

    expectApiError(await accept(otherSupport, group.id, requestId), 403, 'FORBIDDEN');
    expectApiError(await accept(thirdSupport, group.id, requestId), 403, 'FORBIDDEN');
    expect(await openRequestId(group.id, otherSupport.id)).toBe(requestId);
  });

  it('answers 404 for a request of another group or one that does not exist', async () => {
    const group = await makeGroup([support.id]);
    const other = await makeGroup([support.id]);
    expectGroup(await requestToJoin(otherSupport, other.id), 201);
    const requestId = await openRequestId(other.id, otherSupport.id);

    expectApiError(await accept(support, group.id, requestId), 404, 'NOT_FOUND');
    expectApiError(await accept(support, group.id, 2_000_000_000), 404, 'NOT_FOUND');
    // Still open in its own group.
    expect(await openRequestId(other.id, otherSupport.id)).toBe(requestId);
  });

  it('drops the request of someone who can no longer be in a group, with 409', async () => {
    for (const change of [{ isActive: false }, { role: 'REQUESTER' as const }]) {
      const asker = await createTestUser({ role: 'SUPPORT' });
      const group = await makeGroup([support.id]);
      expectGroup(await requestToJoin(asker, group.id), 201);
      const requestId = await openRequestId(group.id, asker.id);
      // Changed straight in the database: the user service would drop the request itself.
      await prisma.user.update({ where: { id: asker.id }, data: change });

      expectApiError(await accept(support, group.id, requestId), 409, 'CONFLICT');
      expect(await openRequestId(group.id, asker.id)).toBeUndefined();
      expect(await prisma.groupMember.count({ where: { groupId: group.id } })).toBe(1);
    }
  });
});

// ---------------------------------------------------------------------------

describe('DELETE /api/groups/:id/join-requests/:requestId', () => {
  const removeRequest = (user: TestUser, groupId: number, requestId: number | undefined) =>
    call(user, 'DELETE', `/api/groups/${groupId}/join-requests/${requestId}`);

  it('lets a member or an admin decline, and the person asking withdraw', async () => {
    for (const user of [support, admin, otherSupport]) {
      const group = await makeGroup([support.id]);
      expectGroup(await requestToJoin(otherSupport, group.id), 201);
      const requestId = await openRequestId(group.id, otherSupport.id);

      const updated = expectGroup(await removeRequest(user, group.id, requestId));
      expect(updated.joinRequests).toEqual([]);
      expect(updated.myJoinRequestId).toBeNull();
      expect(memberIdsOf(updated)).toEqual([support.id]);
      expect(await openRequestId(group.id, otherSupport.id)).toBeUndefined();
      expect(await auditEntriesFor(group.id)).toHaveLength(0);

      expectApiError(await removeRequest(user, group.id, requestId), 404, 'NOT_FOUND');
    }
  });

  it('refuses everyone else', async () => {
    const group = await makeGroup([support.id]);
    expectGroup(await requestToJoin(otherSupport, group.id), 201);
    const requestId = await openRequestId(group.id, otherSupport.id);

    expectApiError(await removeRequest(thirdSupport, group.id, requestId), 403, 'FORBIDDEN');
    expect(await openRequestId(group.id, otherSupport.id)).toBe(requestId);
  });

  it('answers 404 for a request of another group', async () => {
    const group = await makeGroup([support.id]);
    const other = await makeGroup();
    expectGroup(await requestToJoin(otherSupport, other.id), 201);
    const requestId = await openRequestId(other.id, otherSupport.id);

    expectApiError(await removeRequest(admin, group.id, requestId), 404, 'NOT_FOUND');
    expect(await openRequestId(other.id, otherSupport.id)).toBe(requestId);
  });
});

// ---------------------------------------------------------------------------

describe('changing a user (PATCH /api/users/:id)', () => {
  const patchUser = (id: number, body: unknown) => call(admin, 'PATCH', `/api/users/${id}`, body);

  it('removes someone who becomes a requester from every group and drops their requests', async () => {
    const mover = await createTestUser({ role: 'SUPPORT' });
    const first = await makeGroup([mover.id, support.id]);
    const second = await makeGroup([mover.id]);
    const third = await makeGroup([support.id]);
    expectGroup(await requestToJoin(mover, third.id), 201);

    expect((await patchUser(mover.id, { role: 'REQUESTER' })).status).toBe(200);

    expect(await prisma.groupMember.count({ where: { userId: mover.id } })).toBe(0);
    expect(await prisma.groupJoinRequest.count({ where: { userId: mover.id } })).toBe(0);
    expect(memberIdsOf(await seenBy(admin, first.id))).toEqual([support.id]);

    // One entry per group they left.
    for (const group of [first, second]) {
      const audit = await auditEntriesFor(group.id);
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        action: 'GROUP_MEMBER_REMOVED',
        actorId: admin.id,
        details: { userId: mover.id, how: 'roleChanged' },
      });
    }
    expect(await auditEntriesFor(third.id)).toHaveLength(0);
  });

  it('keeps the groups of someone who changes between Support and Admin, or is deactivated', async () => {
    const user = await createTestUser({ role: 'SUPPORT' });
    const group = await makeGroup([user.id]);

    expect((await patchUser(user.id, { role: 'ADMIN' })).status).toBe(200);
    expect((await patchUser(user.id, { isActive: false })).status).toBe(200);

    expect(memberIdsOf(await seenBy(admin, group.id))).toEqual([user.id]);
    expect(await auditEntriesFor(group.id)).toHaveLength(0);
  });
});
