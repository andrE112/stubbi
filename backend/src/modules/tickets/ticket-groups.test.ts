// Integration tests for tickets assigned to whole groups (F-21): the groups on the list and
// the detail, PUT /api/tickets/:id/assignees with groupIds, the assignee filter, and the
// automatic assignment on start. A group's current members count as assignees (a "live"
// link). Every test makes its own tickets and groups, and the suite deletes them afterwards.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  pageSchema,
  ticketDetailSchema,
  ticketListItemSchema,
  type TicketDetail,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import {
  cleanUpTestData,
  createTestCategory,
  createTestGroup,
  createTestUser,
  expectApiError,
  startTestServer,
  trackTicket,
  type TestResponse,
} from '../../test-helpers.ts';

const app = startTestServer();

afterAll(async () => {
  await app.close();
  await cleanUpTestData();
});

type TestUser = Awaited<ReturnType<typeof createTestUser>>;

let requester: TestUser;
let support: TestUser;
let otherSupport: TestUser;
let admin: TestUser;
let categoryId: number;

beforeAll(async () => {
  requester = await createTestUser({ role: 'REQUESTER', fullName: 'Rita Requester' });
  support = await createTestUser({ role: 'SUPPORT', fullName: 'Sam Support' });
  otherSupport = await createTestUser({ role: 'SUPPORT', fullName: 'Sue Support' });
  admin = await createTestUser({ role: 'ADMIN', fullName: 'Ada Admin' });
  // Own category, so tickets from other test files never end up in these lists.
  categoryId = (await createTestCategory()).id;
});

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function uniqueTag() {
  return randomUUID().replaceAll('-', '').slice(0, 10);
}

function call(user: TestUser, method: string, path: string, body?: unknown) {
  return app.request(method, path, { token: user.token, body });
}

function expectTicket(response: TestResponse, status = 200): TicketDetail {
  expect(response.status).toBe(status);
  return ticketDetailSchema.parse(response.body);
}

async function createTicket(title = `Group ticket ${uniqueTag()}`): Promise<TicketDetail> {
  const response = await call(requester, 'POST', '/api/tickets', {
    title,
    description: 'Something does not work.',
    categoryId,
  });
  const ticket = expectTicket(response, 201);
  trackTicket(ticket.id);
  return ticket;
}

function setAssignees(user: TestUser, id: number, assigneeIds: number[], groupIds: number[]) {
  return call(user, 'PUT', `/api/tickets/${id}/assignees`, { assigneeIds, groupIds });
}

function start(user: TestUser, id: number) {
  return call(user, 'POST', `/api/tickets/${id}/status`, { status: 'IN_PROGRESS' });
}

function getTicket(user: TestUser, id: number) {
  return call(user, 'GET', `/api/tickets/${id}`).then((response) => expectTicket(response));
}

function makeGroup(memberIds: number[] = [], isActive = true) {
  return createTestGroup({ memberIds, isActive, name: `Test group ${uniqueTag()}` });
}

const groupIdsOf = (ticket: { groups: { id: number }[] }) => ticket.groups.map((g) => g.id);

// ---------------------------------------------------------------------------

describe('groups on the ticket list and detail', () => {
  it('shows each group with its current members sorted by name, to staff and the requester', async () => {
    const group = await makeGroup([otherSupport.id, admin.id, support.id]);
    const ticket = await createTicket();
    expectTicket(await setAssignees(support, ticket.id, [], [group.id]));

    for (const user of [requester, support, admin]) {
      const detail = await getTicket(user, ticket.id);
      // Exactly these fields: in particular no email of any member.
      expect(detail.groups).toEqual([
        {
          id: group.id,
          name: group.name,
          isActive: true,
          members: [
            { id: admin.id, fullName: 'Ada Admin' },
            { id: support.id, fullName: 'Sam Support' },
            { id: otherSupport.id, fullName: 'Sue Support' },
          ],
        },
      ]);
    }

    const response = await call(
      support,
      'GET',
      `/api/tickets?q=${encodeURIComponent(ticket.title)}`,
    );
    const page = pageSchema(ticketListItemSchema).parse(response.body);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]!.groups).toEqual((await getTicket(support, ticket.id)).groups);
  });

  it('lists groups in the order they were assigned', async () => {
    const first = await makeGroup();
    const second = await makeGroup();
    const third = await makeGroup();
    const ticket = await createTicket();

    expectTicket(await setAssignees(support, ticket.id, [], [second.id]));
    // Assigned together: the group id decides between them.
    const updated = expectTicket(
      await setAssignees(support, ticket.id, [], [third.id, second.id, first.id]),
    );
    expect(groupIdsOf(updated)).toEqual([second.id, ...[first.id, third.id].sort((a, b) => a - b)]);
  });

  it('is a live link: people who join or leave the group later show up or disappear', async () => {
    const group = await makeGroup([support.id]);
    const ticket = await createTicket();
    expectTicket(await setAssignees(support, ticket.id, [], [group.id]));

    expect(
      (await call(admin, 'POST', `/api/groups/${group.id}/members`, { userId: otherSupport.id }))
        .status,
    ).toBe(200);
    const grown = await getTicket(support, ticket.id);
    expect(grown.groups[0]!.members.map((member) => member.id)).toEqual([
      support.id,
      otherSupport.id,
    ]);
    // No history entry: the ticket itself didn't change.
    expect(grown.events.map((event) => event.type)).toEqual(['CREATED', 'ASSIGNEES_CHANGED']);

    // The new member finds the ticket under "assigned to me" at once.
    const mine = await call(
      otherSupport,
      'GET',
      `/api/tickets?q=${encodeURIComponent(ticket.title)}&assignee=me`,
    );
    expect(pageSchema(ticketListItemSchema).parse(mine.body).total).toBe(1);

    expect(
      (await call(support, 'DELETE', `/api/groups/${group.id}/members/${support.id}`)).status,
    ).toBe(200);
    const shrunk = await getTicket(admin, ticket.id);
    expect(shrunk.groups[0]!.members.map((member) => member.id)).toEqual([otherSupport.id]);
  });
});

// ---------------------------------------------------------------------------

describe('PUT /api/tickets/:id/assignees with groups', () => {
  it('adds and removes people and groups in one history entry, with the names copied', async () => {
    const network = await makeGroup([otherSupport.id]);
    const printers = await makeGroup();
    const ticket = await createTicket();

    const assigned = expectTicket(
      await setAssignees(support, ticket.id, [support.id], [printers.id, network.id]),
    );
    expect(assigned.assignees.map((person) => person.id)).toEqual([support.id]);
    expect(assigned.events).toHaveLength(2);
    // The groups in the order of the request.
    expect(assigned.events.at(-1)).toMatchObject({
      type: 'ASSIGNEES_CHANGED',
      actor: { id: support.id },
      details: {
        added: [{ id: support.id, fullName: 'Sam Support' }],
        removed: [],
        addedGroups: [
          { id: printers.id, name: printers.name },
          { id: network.id, name: network.name },
        ],
        removedGroups: [],
      },
    });

    // Names are copied when the entry is written: after a rename, older entries keep the old
    // name and new entries have the new one.
    const renamed = `${printers.name} 2`;
    await prisma.group.update({ where: { id: printers.id }, data: { name: renamed } });
    const swapped = expectTicket(await setAssignees(admin, ticket.id, [support.id], [network.id]));
    expect(groupIdsOf(swapped)).toEqual([network.id]);
    expect(swapped.events.at(-1)?.details).toEqual({
      added: [],
      removed: [],
      addedGroups: [],
      removedGroups: [{ id: printers.id, name: renamed }],
    });
    expect(swapped.events[1]?.details).toMatchObject({
      addedGroups: [{ id: printers.id, name: printers.name }, expect.anything()],
    });

    // Both lists at once: the person out, the other group back in.
    const both = expectTicket(await setAssignees(admin, ticket.id, [], [network.id, printers.id]));
    expect(both.assignees).toEqual([]);
    expect(both.events.at(-1)?.details).toEqual({
      added: [],
      removed: [{ id: support.id, fullName: 'Sam Support' }],
      addedGroups: [{ id: printers.id, name: renamed }],
      removedGroups: [],
    });
  });

  it('treats the same people and groups in another order as a no-op', async () => {
    const first = await makeGroup();
    const second = await makeGroup();
    const ticket = await createTicket();
    expectTicket(
      await setAssignees(support, ticket.id, [support.id, admin.id], [first.id, second.id]),
    );
    const before = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });

    const same = expectTicket(
      await setAssignees(admin, ticket.id, [admin.id, support.id], [second.id, first.id]),
    );
    expect(same.events).toHaveLength(2);
    const after = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(after.updatedAt).toEqual(before.updatedAt);
  });

  it('only adds active groups, but keeps one deactivated after it was assigned', async () => {
    const active = await makeGroup();
    const inactive = await makeGroup([], false);
    const ticket = await createTicket();

    for (const groupIds of [[inactive.id], [active.id, inactive.id], [2_000_000_000]]) {
      const error = expectApiError(
        await setAssignees(support, ticket.id, [], groupIds),
        400,
        'VALIDATION_ERROR',
      );
      expect(error.details).toEqual([{ path: 'groupIds', message: 'Choose active groups only.' }]);
    }
    expect((await getTicket(support, ticket.id)).groups).toEqual([]);

    // Assigned while active, then deactivated: it stays, and the others can still change.
    expectTicket(await setAssignees(support, ticket.id, [], [active.id]));
    await prisma.group.update({ where: { id: active.id }, data: { isActive: false } });
    const kept = expectTicket(await setAssignees(support, ticket.id, [support.id], [active.id]));
    expect(kept.groups).toMatchObject([{ id: active.id, isActive: false }]);
    expect(kept.events.at(-1)?.details).toMatchObject({ addedGroups: [], removedGroups: [] });

    // Once removed, it can't come back while deactivated.
    expectTicket(await setAssignees(support, ticket.id, [support.id], []));
    expectApiError(
      await setAssignees(support, ticket.id, [support.id], [active.id]),
      400,
      'VALIDATION_ERROR',
    );
  });

  it('keeps at least one person or group once work has started', async () => {
    const group = await makeGroup([otherSupport.id]);
    const ticket = await createTicket();
    expectTicket(await start(support, ticket.id));

    // A group alone is enough.
    const groupOnly = expectTicket(await setAssignees(support, ticket.id, [], [group.id]));
    expect(groupOnly.assignees).toEqual([]);
    expect(groupIdsOf(groupOnly)).toEqual([group.id]);

    const error = expectApiError(await setAssignees(support, ticket.id, [], []), 409, 'CONFLICT');
    expect(error.message).toBe('A ticket that is being worked on needs at least one assignee.');
    expect(groupIdsOf(await getTicket(support, ticket.id))).toEqual([group.id]);

    // While NEW, both lists may be empty.
    const fresh = await createTicket();
    expectTicket(await setAssignees(support, fresh.id, [], [group.id]));
    const empty = expectTicket(await setAssignees(support, fresh.id, [], []));
    expect(empty.groups).toEqual([]);
  });

  it('validates groupIds: required, unique ids', async () => {
    const group = await makeGroup();
    const ticket = await createTicket();
    for (const body of [
      { assigneeIds: [] },
      { assigneeIds: [], groupIds: [group.id, group.id] },
      { assigneeIds: [], groupIds: ['x'] },
    ]) {
      const error = expectApiError(
        await call(support, 'PUT', `/api/tickets/${ticket.id}/assignees`, body),
        400,
        'VALIDATION_ERROR',
      );
      expect(error.details?.[0]?.path).toMatch(/^groupIds/);
    }
  });

  it('answers 403 for requesters and 409 for a closed ticket', async () => {
    const group = await makeGroup();
    const ticket = await createTicket();
    expectApiError(await setAssignees(requester, ticket.id, [], [group.id]), 403, 'FORBIDDEN');

    expectTicket(
      await call(support, 'POST', `/api/tickets/${ticket.id}/status`, {
        status: 'CLOSED',
        closeReason: 'INVALID',
      }),
    );
    expectApiError(await setAssignees(support, ticket.id, [], [group.id]), 409, 'CONFLICT');
  });
});

// ---------------------------------------------------------------------------

describe('starting a ticket', () => {
  it('assigns the person starting it whenever no person is assigned; a group stays', async () => {
    // A group only (a ticket in a team's queue, F-24): starting work takes it out of the
    // queue, so the starter is assigned personally and the group stays.
    const group = await makeGroup([otherSupport.id]);
    const withGroup = await createTicket();
    expectTicket(await setAssignees(support, withGroup.id, [], [group.id]));

    const started = expectTicket(await start(support, withGroup.id));
    expect(started.assignees.map((person) => person.id)).toEqual([support.id]);
    expect(groupIdsOf(started)).toEqual([group.id]);
    expect(started.events.filter((event) => event.type === 'ASSIGNEES_CHANGED')).toHaveLength(2);

    // A person already assigned: nobody is added.
    const withPerson = await createTicket();
    expectTicket(await setAssignees(support, withPerson.id, [otherSupport.id], []));
    const startedByOther = expectTicket(await start(support, withPerson.id));
    expect(startedByOther.assignees.map((person) => person.id)).toEqual([otherSupport.id]);

    // Nobody at all: the starter is assigned, and the entry has all four lists.
    const empty = await createTicket();
    const auto = expectTicket(await start(support, empty.id));
    expect(auto.assignees.map((person) => person.id)).toEqual([support.id]);
    const stored = await prisma.ticketEvent.findFirstOrThrow({
      where: { ticketId: empty.id, type: 'ASSIGNEES_CHANGED' },
    });
    expect(stored.details).toEqual({
      added: [{ id: support.id, fullName: 'Sam Support' }],
      removed: [],
      addedGroups: [],
      removedGroups: [],
    });
  });
});

// ---------------------------------------------------------------------------

describe('the assignee filter counts group members', () => {
  const tag = uniqueTag();
  let viaGroup: TicketDetail;
  let viaPerson: TicketDetail;
  let nobody: TicketDetail;

  beforeAll(async () => {
    const group = await makeGroup([otherSupport.id, admin.id]);
    viaGroup = await createTicket(`${tag} via group`);
    viaPerson = await createTicket(`${tag} via person`);
    nobody = await createTicket(`${tag} nobody`);
    expectTicket(await setAssignees(support, viaGroup.id, [], [group.id]));
    expectTicket(await setAssignees(support, viaPerson.id, [otherSupport.id], [group.id]));
  });

  async function idsFor(user: TestUser, query: string) {
    const response = await call(user, 'GET', `/api/tickets?q=${tag}&sort=id&order=asc${query}`);
    expect(response.status).toBe(200);
    return pageSchema(ticketListItemSchema)
      .parse(response.body)
      .items.map((item) => item.id);
  }

  it('me: assigned myself or through a group, each ticket once', async () => {
    expect(await idsFor(otherSupport, '&assignee=me')).toEqual([viaGroup.id, viaPerson.id]);
    expect(await idsFor(admin, '&assignee=me')).toEqual([viaGroup.id, viaPerson.id]);
    expect(await idsFor(support, '&assignee=me')).toEqual([]);
  });

  it('a user id: the same for that person', async () => {
    expect(await idsFor(support, `&assignee=${otherSupport.id}`)).toEqual([
      viaGroup.id,
      viaPerson.id,
    ]);
    expect(await idsFor(support, `&assignee=${support.id}`)).toEqual([]);
  });

  it('none: no person and no group', async () => {
    expect(await idsFor(support, '&assignee=none')).toEqual([nobody.id]);
  });
});

// ---------------------------------------------------------------------------

describe('sorting by the Assignees column', () => {
  it('sorts by the first person, else the first group assigned; unassigned tickets last', async () => {
    const tag = uniqueTag();
    // Created in this order, so "Zulu" has the smaller id of the two.
    const zulu = await createTestGroup({ name: `Zulu ${tag}` });
    const mike = await createTestGroup({ name: `Mike ${tag}` });
    const alpha = await createTestGroup({ name: `Alpha ${tag}` });

    // A person and a group: the person's name is shown first ("Sue Support").
    const withPerson = await createTicket(`Sort ${tag} person`);
    expectTicket(await setAssignees(support, withPerson.id, [otherSupport.id], [alpha.id]));
    // Only a group: its name ("Alpha …").
    const alphaOnly = await createTicket(`Sort ${tag} alpha`);
    expectTicket(await setAssignees(support, alphaOnly.id, [], [alpha.id]));
    // Two groups in one request: the first assigned is the smaller id, "Zulu …", although
    // "Mike …" comes first by name.
    const twoGroups = await createTicket(`Sort ${tag} two groups`);
    expectTicket(await setAssignees(support, twoGroups.id, [], [mike.id, zulu.id]));
    // Nobody.
    const nobody = await createTicket(`Sort ${tag} nobody`);

    const ids = async (order: string) => {
      const response = await call(
        support,
        'GET',
        `/api/tickets?q=${tag}&sort=assignees&order=${order}`,
      );
      expect(response.status).toBe(200);
      return pageSchema(ticketListItemSchema)
        .parse(response.body)
        .items.map((item) => item.id);
    };
    expect(await ids('asc')).toEqual([alphaOnly.id, withPerson.id, twoGroups.id, nobody.id]);
    expect(await ids('desc')).toEqual([twoGroups.id, withPerson.id, alphaOnly.id, nobody.id]);
  });
});

describe('history entries from before groups', () => {
  it('still come out with empty group lists', async () => {
    const ticket = await createTicket();
    // Written the way setAssignees did before groups existed.
    const sam = { id: support.id, fullName: 'Sam Support' };
    await prisma.ticketEvent.create({
      data: {
        ticketId: ticket.id,
        actorId: admin.id,
        type: 'ASSIGNEES_CHANGED',
        details: { added: [sam], removed: [] },
      },
    });

    // The raw answer already has all four keys (not just the shared schema's defaults).
    const response = await call(support, 'GET', `/api/tickets/${ticket.id}`);
    const raw = response.body as { events: { details: unknown }[] };
    expect(raw.events.at(-1)?.details).toEqual({
      added: [sam],
      removed: [],
      addedGroups: [],
      removedGroups: [],
    });
    expect(expectTicket(response).events.at(-1)?.type).toBe('ASSIGNEES_CHANGED');
  });
});
