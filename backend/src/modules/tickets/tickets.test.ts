// Integration tests for /api/tickets and /api/users/options (F-06 to F-11): the real app on
// a random port, called with fetch against the test database. Every test creates its own
// users, category and tickets with unique names, and the suite deletes them afterwards.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MAX_ASSIGNEES,
  pageSchema,
  ticketDetailSchema,
  ticketListItemSchema,
  userOptionSchema,
  type TicketDetail,
  type TicketStatus,
} from '@stubbi/shared';
import { z } from 'zod';
import { prisma } from '../../db.ts';
import {
  cleanUpTestData,
  createTestCategory,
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

// People and a category shared by all tests in this file.
let requester: TestUser;
let otherRequester: TestUser;
let support: TestUser;
let otherSupport: TestUser;
let admin: TestUser;
let categoryId: number;

beforeAll(async () => {
  requester = await createTestUser({ role: 'REQUESTER', fullName: 'Rita Requester' });
  otherRequester = await createTestUser({ role: 'REQUESTER', fullName: 'Otto Other' });
  support = await createTestUser({ role: 'SUPPORT', fullName: 'Sam Support' });
  otherSupport = await createTestUser({ role: 'SUPPORT', fullName: 'Sue Support' });
  admin = await createTestUser({ role: 'ADMIN', fullName: 'Ada Admin' });
  categoryId = (await createTestCategory()).id;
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

/** Asserts a 200 or 201 answer and returns the parsed ticket. */
function expectTicket(response: TestResponse, status = 200): TicketDetail {
  expect(response.status).toBe(status);
  return ticketDetailSchema.parse(response.body);
}

/** Creates a ticket through the API and remembers it for the cleanup. */
async function createTicket(
  user: TestUser,
  overrides: Record<string, unknown> = {},
): Promise<TicketDetail> {
  const response = await call(user, 'POST', '/api/tickets', {
    title: `Test ticket ${uniqueTag()}`,
    description: 'Something does not work.',
    categoryId,
    ...overrides,
  });
  const ticket = expectTicket(response, 201);
  trackTicket(ticket.id);
  return ticket;
}

/** A ticket of `requester` that Support has already started working on. */
async function createStartedTicket(starter: TestUser = support): Promise<TicketDetail> {
  const ticket = await createTicket(requester);
  expectTicket(
    await call(starter, 'POST', `/api/tickets/${ticket.id}/status`, { status: 'IN_PROGRESS' }),
  );
  return ticket;
}

function setStatus(user: TestUser, id: number, body: Record<string, unknown>) {
  return call(user, 'POST', `/api/tickets/${id}/status`, body);
}

/** Replaces the ticket's assignees with the given users (and groups, none by default). */
function setAssignees(user: TestUser, id: number, assigneeIds: number[], groupIds: number[] = []) {
  return call(user, 'PUT', `/api/tickets/${id}/assignees`, { assigneeIds, groupIds });
}

/** Moves a ticket along a path of statuses, as the people the lifecycle allows. */
async function moveTo(ticketId: number, status: TicketStatus) {
  const steps: Record<string, () => Promise<unknown>> = {
    IN_PROGRESS: () => setStatus(support, ticketId, { status: 'IN_PROGRESS' }),
    WAITING_ON_REQUESTER: () =>
      setStatus(support, ticketId, { status: 'WAITING_ON_REQUESTER', comment: 'Which printer?' }),
    RESOLVED: () =>
      setStatus(support, ticketId, { status: 'RESOLVED', comment: 'Replaced toner.' }),
    CLOSED: () => setStatus(requester, ticketId, { status: 'CLOSED' }),
  };
  const path: Record<string, TicketStatus[]> = {
    IN_PROGRESS: ['IN_PROGRESS'],
    WAITING_ON_REQUESTER: ['IN_PROGRESS', 'WAITING_ON_REQUESTER'],
    RESOLVED: ['IN_PROGRESS', 'RESOLVED'],
    CLOSED: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'],
  };
  for (const step of path[status] ?? []) await steps[step]!();
}

// ---------------------------------------------------------------------------

describe('access control', () => {
  it('answers 401 without a token', async () => {
    for (const [method, path] of [
      ['GET', '/api/tickets'],
      ['POST', '/api/tickets'],
      ['GET', '/api/tickets/1'],
      ['PATCH', '/api/tickets/1'],
      ['POST', '/api/tickets/1/status'],
      ['PUT', '/api/tickets/1/assignees'],
      ['DELETE', '/api/tickets/1'],
      ['GET', '/api/users/options'],
    ] as const) {
      expectApiError(await app.request(method, path), 401, 'UNAUTHENTICATED');
    }
  });

  it('blocks users who still have a temporary password', async () => {
    const user = await createTestUser({ role: 'SUPPORT', mustChangePassword: true });
    expectApiError(await call(user, 'GET', '/api/tickets'), 403, 'PASSWORD_CHANGE_REQUIRED');
    expectApiError(
      await call(user, 'POST', '/api/tickets', {
        title: 'Never created',
        description: 'x',
        categoryId,
      }),
      403,
      'PASSWORD_CHANGE_REQUIRED',
    );
    expectApiError(await call(user, 'GET', '/api/users/options'), 403, 'PASSWORD_CHANGE_REQUIRED');
  });

  it("answers 404 for another requester's ticket on every endpoint, like for an unknown one", async () => {
    const ticket = await createTicket(requester);
    const id = ticket.id;

    expectApiError(await call(otherRequester, 'GET', `/api/tickets/${id}`), 404, 'NOT_FOUND');
    expectApiError(
      await call(otherRequester, 'PATCH', `/api/tickets/${id}`, { title: 'Hijacked title' }),
      404,
      'NOT_FOUND',
    );
    expectApiError(
      await setStatus(otherRequester, id, { status: 'CLOSED', closeReason: 'INVALID' }),
      404,
      'NOT_FOUND',
    );
    expectApiError(
      await call(otherRequester, 'PUT', `/api/tickets/${id}/assignees`, {
        assigneeIds: [],
        groupIds: [],
      }),
      404,
      'NOT_FOUND',
    );
    expectApiError(await call(otherRequester, 'DELETE', `/api/tickets/${id}`), 404, 'NOT_FOUND');

    // The ticket is untouched, and the owner still sees it.
    const still = expectTicket(await call(requester, 'GET', `/api/tickets/${id}`));
    expect(still.title).toBe(ticket.title);
    expect(still.status).toBe('NEW');
  });

  it('answers 404 for numbers that are not ticket IDs', async () => {
    expectApiError(await call(support, 'GET', '/api/tickets/abc'), 404, 'NOT_FOUND');
    expectApiError(await call(support, 'GET', '/api/tickets/0'), 404, 'NOT_FOUND');
    expectApiError(await call(support, 'GET', '/api/tickets/2147483647'), 404, 'NOT_FOUND');
    expectApiError(await call(admin, 'DELETE', '/api/tickets/abc'), 404, 'NOT_FOUND');
  });
});

// ---------------------------------------------------------------------------

describe('POST /api/tickets', () => {
  it('lets a requester create a ticket for themselves, priority MEDIUM by default', async () => {
    const ticket = await createTicket(requester, { title: '  Printer is jammed  ' });

    expect(ticket.title).toBe('Printer is jammed');
    expect(ticket.status).toBe('NEW');
    expect(ticket.priority).toBe('MEDIUM');
    expect(ticket.requester).toEqual({ id: requester.id, fullName: 'Rita Requester' });
    expect(ticket.createdBy.id).toBe(requester.id);
    expect(ticket.assignees).toEqual([]);
    expect(ticket.closedAt).toBeNull();
    expect(ticket.events).toHaveLength(1);
    expect(ticket.events[0]).toMatchObject({
      type: 'CREATED',
      details: null,
      comment: null,
      actor: { id: requester.id },
    });
    // The owner of a new ticket may edit its text and nothing else.
    expect(ticket.actions).toMatchObject({
      canEditText: true,
      canEditPriorityAndCategory: false,
      canAssign: false,
      canDelete: false,
      transitions: [],
    });
  });

  it('keeps the priority a requester chose', async () => {
    const ticket = await createTicket(requester, { priority: 'URGENT' });
    expect(ticket.priority).toBe('URGENT');
  });

  it('refuses a requester who sends requesterId', async () => {
    const response = await call(requester, 'POST', '/api/tickets', {
      title: 'On behalf of someone',
      description: 'x',
      categoryId,
      requesterId: otherRequester.id,
    });
    expectApiError(response, 403, 'FORBIDDEN');
  });

  it('lets Support create a ticket on behalf of a requester', async () => {
    const ticket = await createTicket(support, { requesterId: requester.id });
    expect(ticket.requester.id).toBe(requester.id);
    expect(ticket.createdBy).toEqual({ id: support.id, fullName: 'Sam Support' });
    expect(ticket.events[0]?.actor?.id).toBe(support.id);

    // Without requesterId, Support is the requester.
    const own = await createTicket(admin);
    expect(own.requester.id).toBe(admin.id);
  });

  it('refuses an unknown or inactive category and requester with 400', async () => {
    const inactiveCategory = await createTestCategory({ isActive: false });
    const inactiveUser = await createTestUser({ isActive: false });
    const base = { title: 'Valid title here', description: 'x', categoryId };

    const badCategories = [inactiveCategory.id, 2_000_000_000];
    for (const id of badCategories) {
      const error = expectApiError(
        await call(requester, 'POST', '/api/tickets', { ...base, categoryId: id }),
        400,
        'VALIDATION_ERROR',
      );
      expect(error.details?.[0]?.path).toBe('categoryId');
    }
    for (const id of [inactiveUser.id, 2_000_000_000]) {
      const error = expectApiError(
        await call(support, 'POST', '/api/tickets', { ...base, requesterId: id }),
        400,
        'VALIDATION_ERROR',
      );
      expect(error.details?.[0]?.path).toBe('requesterId');
    }
  });

  it('validates the body', async () => {
    const response = await call(requester, 'POST', '/api/tickets', {
      title: 'abc',
      description: '',
      categoryId,
    });
    const error = expectApiError(response, 400, 'VALIDATION_ERROR');
    expect(error.details?.map((detail) => detail.path).sort()).toEqual(['description', 'title']);
  });

  // The database stores IDs as 32-bit integers; a bigger number must not reach it (500).
  it('answers 400, not 500, for IDs too large for the database', async () => {
    const tooBig = 3_000_000_000;
    const create = await call(support, 'POST', '/api/tickets', {
      title: 'A valid title',
      description: 'Text',
      categoryId: tooBig,
      requesterId: tooBig,
    });
    const error = expectApiError(create, 400, 'VALIDATION_ERROR');
    expect(error.details?.map((detail) => detail.path).sort()).toEqual([
      'categoryId',
      'requesterId',
    ]);

    for (const query of [`categoryId=${tooBig}`, `assignee=${tooBig}`]) {
      expectApiError(await call(support, 'GET', `/api/tickets?${query}`), 400, 'VALIDATION_ERROR');
    }
  });
});

// ---------------------------------------------------------------------------

describe('GET /api/tickets', () => {
  // Own category, so tickets from other test files never end up in these lists.
  let listCategoryId: number;
  let secondCategoryId: number;
  const tag = uniqueTag();
  const tickets: Record<string, TicketDetail> = {};

  beforeAll(async () => {
    listCategoryId = (await createTestCategory()).id;
    secondCategoryId = (await createTestCategory()).id;

    const make = (key: string, user: TestUser, extra: Record<string, unknown>) =>
      createTicket(user, { categoryId: listCategoryId, ...extra }).then((t) => (tickets[key] = t));

    await make('low', support, {
      title: `${tag} alpha`,
      requesterId: requester.id,
      priority: 'LOW',
    });
    await make('high', support, {
      title: `${tag} Bravo 50% done`,
      requesterId: requester.id,
      priority: 'HIGH',
      categoryId: secondCategoryId,
    });
    await make('urgent', otherRequester, { title: `${tag} charlie_x`, priority: 'URGENT' });
    await make('medium', requester, { title: `${tag} delta`, priority: 'MEDIUM' });

    // alpha is being worked on by Support, who then adds otherSupport to it.
    // bravo is assigned to otherSupport and the admin while it is still NEW.
    await setStatus(support, tickets.low!.id, { status: 'IN_PROGRESS' });
    expectTicket(await setAssignees(support, tickets.low!.id, [support.id, otherSupport.id]));
    expectTicket(await setAssignees(support, tickets.high!.id, [otherSupport.id, admin.id]));
  });

  /** Lists tickets of this describe block as `user`; `query` is appended to the URL. */
  async function list(user: TestUser, query = '') {
    const response = await call(user, 'GET', `/api/tickets?q=${tag}${query}`);
    expect(response.status).toBe(200);
    return pageSchema(ticketListItemSchema).parse(response.body);
  }
  const titlesOf = (page: { items: { title: string }[] }) =>
    page.items.map((item) => item.title.replace(`${tag} `, '')).sort();

  it('limits requesters to their own tickets, whatever they ask for', async () => {
    const mine = await list(requester);
    expect(titlesOf(mine)).toEqual(['Bravo 50% done', 'alpha', 'delta']);
    expect(mine.total).toBe(3);

    const response = await call(requester, 'GET', `/api/tickets?q=${tag}&assignee=none&status=NEW`);
    const page = pageSchema(ticketListItemSchema).parse(response.body);
    expect(titlesOf(page)).toEqual(['delta']);

    // Another requester sees only theirs, even when asking for the first one's tickets.
    expect(titlesOf(await list(otherRequester))).toEqual(['charlie_x']);
  });

  it('shows Support and Admin every ticket', async () => {
    const all = ['Bravo 50% done', 'alpha', 'charlie_x', 'delta'];
    expect(titlesOf(await list(support))).toEqual(all);
    expect(titlesOf(await list(admin))).toEqual(all);
  });

  it('returns list items with category, requester and assignees', async () => {
    const page = await list(support, '&status=IN_PROGRESS');
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      id: tickets.low!.id,
      category: { id: listCategoryId },
      requester: { id: requester.id },
    });
    // In the order they were assigned, with nothing but id and name.
    expect(page.items[0]!.assignees).toEqual([
      { id: support.id, fullName: 'Sam Support' },
      { id: otherSupport.id, fullName: 'Sue Support' },
    ]);
  });

  it('filters by status, priority and category (one or several values)', async () => {
    expect(titlesOf(await list(support, '&status=IN_PROGRESS'))).toEqual(['alpha']);
    expect(titlesOf(await list(support, '&status=IN_PROGRESS&status=NEW')).length).toBe(4);
    expect(titlesOf(await list(support, '&priority=URGENT'))).toEqual(['charlie_x']);
    expect(titlesOf(await list(support, '&priority=URGENT&priority=LOW'))).toEqual([
      'alpha',
      'charlie_x',
    ]);
    expect(titlesOf(await list(support, `&categoryId=${secondCategoryId}`))).toEqual([
      'Bravo 50% done',
    ]);
    expect(
      (await list(support, `&categoryId=${secondCategoryId}&categoryId=${listCategoryId}`)).total,
    ).toBe(4);
  });

  it('filters by assignee: me, none or a user, among several assignees', async () => {
    expect(titlesOf(await list(support, '&assignee=me'))).toEqual(['alpha']);
    expect(titlesOf(await list(admin, '&assignee=me'))).toEqual(['Bravo 50% done']);
    // otherSupport is one of two assignees on both tickets.
    expect(titlesOf(await list(otherSupport, '&assignee=me'))).toEqual(['Bravo 50% done', 'alpha']);
    expect(titlesOf(await list(support, '&assignee=none'))).toEqual(['charlie_x', 'delta']);
    expect(titlesOf(await list(support, `&assignee=${otherSupport.id}`))).toEqual([
      'Bravo 50% done',
      'alpha',
    ]);
    expect(titlesOf(await list(support, `&assignee=${admin.id}`))).toEqual(['Bravo 50% done']);
    // Every ticket appears once, however many assignees it has.
    expect((await list(support)).total).toBe(4);
  });

  it('filters by creation day, both days included', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const day = (offset: number) =>
      new Date(Date.now() + offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    expect((await list(support, `&createdFrom=${today}&createdTo=${today}`)).total).toBe(4);
    expect((await list(support, `&createdFrom=${day(-1)}&createdTo=${day(1)}`)).total).toBe(4);
    expect((await list(support, `&createdFrom=${day(1)}`)).total).toBe(0);
    expect((await list(support, `&createdTo=${day(-1)}`)).total).toBe(0);
    expectApiError(
      await call(support, 'GET', '/api/tickets?createdFrom=yesterday'),
      400,
      'VALIDATION_ERROR',
    );
  });

  it('searches by ticket number, with or without #', async () => {
    const id = tickets.urgent!.id;
    for (const q of [`${id}`, `%23${id}`]) {
      const response = await call(support, 'GET', `/api/tickets?q=${q}`);
      const page = pageSchema(ticketListItemSchema).parse(response.body);
      expect(page.items.map((item) => item.id)).toContain(id);
    }
    // A number nobody has, even one too big for the database, simply finds nothing.
    const none = await call(support, 'GET', '/api/tickets?q=99999999999999');
    expect(pageSchema(ticketListItemSchema).parse(none.body).total).toBe(0);
  });

  it('searches titles ignoring case and treats % and _ as plain characters', async () => {
    const response = await call(support, 'GET', `/api/tickets?q=${tag}%20bravo`);
    expect(titlesOf(parsePage(response))).toEqual(['Bravo 50% done']);

    // "50%" finds only the title with a literal 50%, not everything starting with 50.
    expect(
      titlesOf(parsePage(await call(support, 'GET', `/api/tickets?q=${tag}%20bravo%2050%25`))),
    ).toEqual(['Bravo 50% done']);
    // (Full-text search ignores signs: "tag%" searches the word "tag". What this test checks
    // is that the title search doesn't treat % and _ as wildcards, as the cases around show.)
    expect(
      titlesOf(parsePage(await call(support, 'GET', `/api/tickets?q=${tag}%20charlie_x`))),
    ).toEqual(['charlie_x']);
    expect(
      titlesOf(parsePage(await call(support, 'GET', `/api/tickets?q=${tag}%20charlie_`))),
    ).toEqual(['charlie_x']);
    expect(
      titlesOf(parsePage(await call(support, 'GET', `/api/tickets?q=${tag}%20_harlie`))),
    ).toEqual([]);
  });

  it('sorts by priority in both directions, with the id as tie-breaker', async () => {
    const priorities = async (order: string) =>
      (await list(support, `&sort=priority&order=${order}`)).items.map((item) => item.priority);
    expect(await priorities('asc')).toEqual(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
    expect(await priorities('desc')).toEqual(['URGENT', 'HIGH', 'MEDIUM', 'LOW']);

    const byId = await list(support, '&sort=id&order=asc');
    const ids = byId.items.map((item) => item.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expectApiError(
      await call(support, 'GET', '/api/tickets?sort=description'),
      400,
      'VALIDATION_ERROR',
    );
  });

  it('sorts by title, category name and requester name in both directions', async () => {
    for (const sort of [
      'title',
      'category',
      'requester',
      // (assignees has its own test: unassigned tickets stay last in both directions)
      'status',
      'createdAt',
      'updatedAt',
    ]) {
      const ids = async (order: string) =>
        (await list(support, `&sort=${sort}&order=${order}`)).items.map((item) => item.id);
      const ascending = await ids('asc');
      // The id breaks ties in the same direction, so descending is exactly the reverse.
      expect(ascending).toHaveLength(4);
      expect(await ids('desc')).toEqual([...ascending].reverse());
    }
    // The titles really are in order, upper and lower case mixed as in a dictionary.
    const byTitle = await list(support, '&sort=title&order=asc');
    expect(byTitle.items.map((item) => item.title.replace(`${tag} `, ''))).toEqual([
      'alpha',
      'Bravo 50% done',
      'charlie_x',
      'delta',
    ]);
  });

  it('sorts by the first assignee shown, unassigned tickets last in both directions', async () => {
    // alpha: Sam (support) first, then otherSupport. Bravo: otherSupport first, then the
    // admin. charlie_x and delta: nobody.
    const names = (page: Awaited<ReturnType<typeof list>>) =>
      page.items.map((item) => item.assignees[0]?.fullName ?? 'unassigned');
    const ascending = await list(support, '&sort=assignees&order=asc');
    const descending = await list(support, '&sort=assignees&order=desc');

    const firstNames = names(ascending).filter((name) => name !== 'unassigned');
    expect(firstNames).toEqual(
      [...firstNames].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })),
    );
    expect(names(ascending).slice(-2)).toEqual(['unassigned', 'unassigned']);
    expect(names(descending).slice(-2)).toEqual(['unassigned', 'unassigned']);
    expect(names(descending).slice(0, 2)).toEqual([...firstNames].reverse());

    // Pages cut the sorted list, and the total counts every match.
    const second = await list(support, '&sort=assignees&order=asc&pageSize=3&page=2');
    expect(second).toMatchObject({ total: 4, page: 2 });
    expect(second.items.map((item) => item.id)).toEqual([ascending.items[3]!.id]);
  });

  it('paginates and reports the total', async () => {
    const first = await list(support, '&sort=id&order=asc&pageSize=3&page=1');
    const second = await list(support, '&sort=id&order=asc&pageSize=3&page=2');
    expect(first).toMatchObject({ page: 1, pageSize: 3, total: 4 });
    expect(first.items).toHaveLength(3);
    expect(second).toMatchObject({ page: 2, pageSize: 3, total: 4 });
    expect(second.items).toHaveLength(1);
    expect(second.items[0]!.id).toBeGreaterThan(first.items[2]!.id);
    expectApiError(
      await call(support, 'GET', '/api/tickets?pageSize=1000'),
      400,
      'VALIDATION_ERROR',
    );
  });
});

function parsePage(response: TestResponse) {
  expect(response.status).toBe(200);
  return pageSchema(ticketListItemSchema).parse(response.body);
}

// ---------------------------------------------------------------------------

describe('GET /api/tickets/:id', () => {
  it('returns the full ticket to its requester and to staff', async () => {
    const ticket = await createTicket(requester);
    for (const user of [requester, support, admin]) {
      const found = expectTicket(await call(user, 'GET', `/api/tickets/${ticket.id}`));
      expect(found.id).toBe(ticket.id);
      expect(found.description).toBe('Something does not work.');
    }
  });

  it('tells each role what it may do', async () => {
    const ticket = await createStartedTicket();
    const asSupport = expectTicket(await call(support, 'GET', `/api/tickets/${ticket.id}`));
    expect(asSupport.actions).toMatchObject({
      canEditText: true,
      canEditPriorityAndCategory: true,
      canAssign: true,
      canDelete: false,
    });
    expect(asSupport.actions.transitions.map((option) => option.to)).toEqual([
      'WAITING_ON_REQUESTER',
      'RESOLVED',
      'CLOSED',
    ]);
    const asAdmin = expectTicket(await call(admin, 'GET', `/api/tickets/${ticket.id}`));
    expect(asAdmin.actions.canDelete).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe('POST /api/tickets/:id/status', () => {
  /** What the database holds about a ticket's comments and history. */
  async function stored(ticketId: number) {
    const comments = await prisma.comment.findMany({ where: { ticketId }, orderBy: { id: 'asc' } });
    const events = await prisma.ticketEvent.findMany({
      where: { ticketId },
      orderBy: { id: 'asc' },
    });
    return { comments, events };
  }

  it('runs through the whole lifecycle and records every step', async () => {
    const ticket = await createTicket(requester);
    const id = ticket.id;

    // NEW -> IN_PROGRESS: no comment needed; the person starting becomes the assignee.
    const started = expectTicket(await setStatus(support, id, { status: 'IN_PROGRESS' }));
    expect(started.status).toBe('IN_PROGRESS');
    expect(started.assignees).toEqual([{ id: support.id, fullName: 'Sam Support' }]);
    expect(started.events.map((event) => event.type)).toEqual([
      'CREATED',
      'STATUS_CHANGED',
      'ASSIGNEES_CHANGED',
    ]);
    expect(started.events[1]).toMatchObject({
      details: { from: 'NEW', to: 'IN_PROGRESS', closeReason: null },
      actor: { id: support.id },
      comment: null,
    });
    expect(started.events[2]).toMatchObject({
      actor: { id: support.id },
      details: { added: [{ id: support.id, fullName: 'Sam Support' }], removed: [] },
    });

    // IN_PROGRESS -> WAITING_ON_REQUESTER needs a comment.
    const waiting = expectTicket(
      await setStatus(support, id, { status: 'WAITING_ON_REQUESTER', comment: 'Which printer?' }),
    );
    expect(waiting.status).toBe('WAITING_ON_REQUESTER');
    expect(waiting.events.at(-1)).toMatchObject({
      type: 'STATUS_CHANGED',
      comment: 'Which printer?',
      details: { from: 'IN_PROGRESS', to: 'WAITING_ON_REQUESTER' },
    });

    // WAITING_ON_REQUESTER -> IN_PROGRESS, with an optional comment.
    const again = expectTicket(
      await setStatus(support, id, { status: 'IN_PROGRESS', comment: 'Thanks, got it.' }),
    );
    expect(again.status).toBe('IN_PROGRESS');
    expect(again.assignees.map((person) => person.id)).toEqual([support.id]);

    // -> RESOLVED needs a comment and sets resolvedAt.
    const resolved = expectTicket(
      await setStatus(support, id, { status: 'RESOLVED', comment: 'Replaced the toner.' }),
    );
    expect(resolved.status).toBe('RESOLVED');
    expect(resolved.resolvedAt).not.toBeNull();
    expect(resolved.closedAt).toBeNull();

    // The requester reopens it: resolvedAt is cleared again.
    const reopened = expectTicket(
      await setStatus(requester, id, { status: 'IN_PROGRESS', comment: 'Still broken.' }),
    );
    expect(reopened.status).toBe('IN_PROGRESS');
    expect(reopened.resolvedAt).toBeNull();
    expect(reopened.events.at(-1)?.actor?.id).toBe(requester.id);

    // Resolved again, and this time the requester confirms.
    expectTicket(await setStatus(support, id, { status: 'RESOLVED', comment: 'Fixed for real.' }));
    const closed = expectTicket(await setStatus(requester, id, { status: 'CLOSED' }));
    expect(closed.status).toBe('CLOSED');
    expect(closed.closedAt).not.toBeNull();
    expect(closed.resolvedAt).not.toBeNull();
    expect(closed.closeReason).toBeNull();
    expect(closed.actions.transitions).toEqual([]);
    expect(closed.actions.canEditText).toBe(false);

    // The database matches: one comment per commented change, each linked to its event.
    const { comments, events } = await stored(id);
    expect(comments.map((comment) => comment.body)).toEqual([
      'Which printer?',
      'Thanks, got it.',
      'Replaced the toner.',
      'Still broken.',
      'Fixed for real.',
    ]);
    expect(comments.every((comment) => !comment.isInternal)).toBe(true);
    expect(comments.map((comment) => comment.authorId)).toEqual([
      support.id,
      support.id,
      support.id,
      requester.id,
      support.id,
    ]);
    expect(events.filter((event) => event.commentId !== null)).toHaveLength(5);
    expect(events).toHaveLength(1 + 7 + 1); // created, seven status changes, one auto-assign
  });

  it('lets Support go from WAITING_ON_REQUESTER straight to RESOLVED', async () => {
    const ticket = await createTicket(requester);
    await moveTo(ticket.id, 'WAITING_ON_REQUESTER');
    const resolved = expectTicket(
      await setStatus(support, ticket.id, { status: 'RESOLVED', comment: 'Solved by phone.' }),
    );
    expect(resolved.status).toBe('RESOLVED');
  });

  it('closes without a solution when Support gives a reason', async () => {
    for (const from of ['NEW', 'IN_PROGRESS', 'WAITING_ON_REQUESTER'] as const) {
      const ticket = await createTicket(requester);
      if (from !== 'NEW') await moveTo(ticket.id, from);

      const closed = expectTicket(
        await setStatus(support, ticket.id, {
          status: 'CLOSED',
          closeReason: 'DUPLICATE',
          comment: 'See the other ticket.',
        }),
      );
      expect(closed.status).toBe('CLOSED');
      expect(closed.closeReason).toBe('DUPLICATE');
      expect(closed.closedAt).not.toBeNull();
      expect(closed.resolvedAt).toBeNull();
      expect(closed.events.at(-1)).toMatchObject({
        details: { from, to: 'CLOSED', closeReason: 'DUPLICATE' },
        comment: 'See the other ticket.',
      });
    }
  });

  it('does not assign the actor when starting a ticket that already has assignees', async () => {
    const ticket = await createTicket(requester);
    expectTicket(await setAssignees(support, ticket.id, [otherSupport.id, support.id]));
    const started = expectTicket(await setStatus(admin, ticket.id, { status: 'IN_PROGRESS' }));
    expect(started.assignees.map((person) => person.id).sort()).toEqual(
      [otherSupport.id, support.id].sort(),
    );
    // Only the assignment made before the start; the history shows who started it.
    expect(started.events.filter((event) => event.type === 'ASSIGNEES_CHANGED')).toHaveLength(1);
    expect(started.events.at(-1)).toMatchObject({
      type: 'STATUS_CHANGED',
      actor: { id: admin.id },
    });
  });

  it('answers 400 when a required comment or close reason is missing', async () => {
    const ticket = await createStartedTicket();
    const id = ticket.id;

    for (const status of ['WAITING_ON_REQUESTER', 'RESOLVED'] as const) {
      const error = expectApiError(
        await setStatus(support, id, { status }),
        400,
        'VALIDATION_ERROR',
      );
      expect(error.details).toEqual([{ path: 'comment', message: expect.any(String) }]);
    }
    const noReason = expectApiError(
      await setStatus(support, id, { status: 'CLOSED', comment: 'Nope.' }),
      400,
      'VALIDATION_ERROR',
    );
    expect(noReason.details?.[0]?.path).toBe('closeReason');

    // A close reason on a change that doesn't take one is refused too.
    const extraReason = expectApiError(
      await setStatus(support, id, {
        status: 'RESOLVED',
        comment: 'Fixed.',
        closeReason: 'INVALID',
      }),
      400,
      'VALIDATION_ERROR',
    );
    expect(extraReason.details?.[0]?.path).toBe('closeReason');

    // An empty comment counts as missing (the schema refuses it), and nothing changed.
    expectApiError(
      await setStatus(support, id, { status: 'RESOLVED', comment: '   ' }),
      400,
      'VALIDATION_ERROR',
    );
    const { comments } = await stored(id);
    expect(comments).toHaveLength(0);
    expect(expectTicket(await call(support, 'GET', `/api/tickets/${id}`)).status).toBe(
      'IN_PROGRESS',
    );
  });

  it('answers 409 for a change the lifecycle does not have', async () => {
    const fresh = await createTicket(requester);
    // A new ticket can't be resolved straight away, and no ticket goes back to NEW.
    expectApiError(
      await setStatus(support, fresh.id, { status: 'RESOLVED', comment: 'x' }),
      409,
      'CONFLICT',
    );
    expectApiError(await setStatus(support, fresh.id, { status: 'NEW' }), 409, 'CONFLICT');

    // Starting a ticket twice: the second start is not a valid change any more.
    expectTicket(await setStatus(support, fresh.id, { status: 'IN_PROGRESS' }));
    expectApiError(await setStatus(support, fresh.id, { status: 'IN_PROGRESS' }), 409, 'CONFLICT');
  });

  it('answers 409 when the role may not make the change', async () => {
    const ticket = await createTicket(requester);
    // A requester cannot start or close work on their own ticket.
    expectApiError(
      await setStatus(requester, ticket.id, { status: 'IN_PROGRESS' }),
      409,
      'CONFLICT',
    );
    expectApiError(
      await setStatus(requester, ticket.id, { status: 'CLOSED', closeReason: 'CANCELLED' }),
      409,
      'CONFLICT',
    );

    await moveTo(ticket.id, 'RESOLVED');
    // Confirming a solution is the requester's decision, not Support's.
    expectApiError(await setStatus(support, ticket.id, { status: 'CLOSED' }), 409, 'CONFLICT');
    expectApiError(
      await setStatus(admin, ticket.id, { status: 'IN_PROGRESS', comment: 'Reopen' }),
      409,
      'CONFLICT',
    );
  });

  it('answers 409 for any change to a closed ticket', async () => {
    const ticket = await createTicket(requester);
    await moveTo(ticket.id, 'CLOSED');

    for (const user of [requester, support, admin]) {
      for (const body of [
        { status: 'IN_PROGRESS', comment: 'Reopen' },
        { status: 'CLOSED', closeReason: 'INVALID' },
        { status: 'RESOLVED', comment: 'Again' },
      ]) {
        expectApiError(await setStatus(user, ticket.id, body), 409, 'CONFLICT');
      }
    }
    expectApiError(
      await call(support, 'PATCH', `/api/tickets/${ticket.id}`, { title: 'Too late to change' }),
      409,
      'CONFLICT',
    );
    expectApiError(await setAssignees(support, ticket.id, [otherSupport.id]), 409, 'CONFLICT');
    expectApiError(
      await call(requester, 'PATCH', `/api/tickets/${ticket.id}`, { title: 'Requester too late' }),
      409,
      'CONFLICT',
    );
  });

  it('lets exactly one of two simultaneous starts win', async () => {
    const ticket = await createTicket(requester);
    const [first, second] = await Promise.all([
      setStatus(support, ticket.id, { status: 'IN_PROGRESS' }),
      setStatus(otherSupport, ticket.id, { status: 'IN_PROGRESS' }),
    ]);

    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const winner = first.status === 200 ? support : otherSupport;
    expectApiError(first.status === 200 ? second : first, 409, 'CONFLICT');

    const final = expectTicket(await call(admin, 'GET', `/api/tickets/${ticket.id}`));
    expect(final.status).toBe('IN_PROGRESS');
    expect(final.assignees.map((person) => person.id)).toEqual([winner.id]);
    // Only the winner's changes were saved: one status change, one assignment.
    expect(final.events.map((event) => event.type)).toEqual([
      'CREATED',
      'STATUS_CHANGED',
      'ASSIGNEES_CHANGED',
    ]);
  });
});

// ---------------------------------------------------------------------------

describe('PUT /api/tickets/:id/assignees', () => {
  const sam = () => ({ id: support.id, fullName: 'Sam Support' });
  const sue = () => ({ id: otherSupport.id, fullName: 'Sue Support' });
  const ada = () => ({ id: admin.id, fullName: 'Ada Admin' });

  /** The ids of the assignees, in the order the API returns them. */
  const idsOf = (ticket: TicketDetail) => ticket.assignees.map((person) => person.id);

  it('lets Support and Admin assign several people at once, with one history entry', async () => {
    const ticket = await createTicket(requester);

    const assigned = expectTicket(await setAssignees(support, ticket.id, [admin.id, support.id]));
    // Assigned in the same request, so the user id decides the order.
    expect(assigned.assignees).toEqual([sam(), ada()].sort((a, b) => a.id - b.id));
    expect(assigned.events).toHaveLength(2);
    // The entry lists the people in the order of the request.
    expect(assigned.events.at(-1)).toMatchObject({
      type: 'ASSIGNEES_CHANGED',
      actor: { id: support.id },
      details: { added: [ada(), sam()], removed: [] },
    });
  });

  it('adds and removes people in one entry, and keeps when the others were assigned', async () => {
    const ticket = await createTicket(requester);
    expectTicket(await setAssignees(support, ticket.id, [support.id]));
    const before = await prisma.ticketAssignee.findUniqueOrThrow({
      where: { ticketId_userId: { ticketId: ticket.id, userId: support.id } },
    });

    // Sue and Ada join; Sam stays.
    const grown = expectTicket(
      await setAssignees(admin, ticket.id, [otherSupport.id, support.id, admin.id]),
    );
    // Sam was assigned first, so he comes first; Sue and Ada joined together.
    expect(grown.assignees[0]).toEqual(sam());
    expect(idsOf(grown).slice(1)).toEqual([otherSupport.id, admin.id].sort((a, b) => a - b));
    expect(grown.events.at(-1)).toMatchObject({
      type: 'ASSIGNEES_CHANGED',
      actor: { id: admin.id },
      details: { added: [sue(), ada()], removed: [] },
    });
    const after = await prisma.ticketAssignee.findUniqueOrThrow({
      where: { ticketId_userId: { ticketId: ticket.id, userId: support.id } },
    });
    expect(after.assignedAt).toEqual(before.assignedAt);

    // Sam and Ada leave, Sue stays: one entry with both removals.
    const shrunk = expectTicket(await setAssignees(support, ticket.id, [otherSupport.id]));
    expect(shrunk.assignees).toEqual([sue()]);
    expect(shrunk.events.at(-1)?.details).toEqual({
      added: [],
      removed: [sam(), ada()],
      addedGroups: [],
      removedGroups: [],
    });

    // Swapping: Sue out, Sam in.
    const swapped = expectTicket(await setAssignees(support, ticket.id, [support.id]));
    expect(swapped.assignees).toEqual([sam()]);
    expect(swapped.events.at(-1)?.details).toEqual({
      added: [sam()],
      removed: [sue()],
      addedGroups: [],
      removedGroups: [],
    });
    expect(swapped.events.filter((event) => event.type === 'ASSIGNEES_CHANGED')).toHaveLength(4);
  });

  it('treats a request that changes nothing as a no-op', async () => {
    const ticket = await createTicket(requester);
    expectTicket(await setAssignees(support, ticket.id, [support.id, otherSupport.id]));
    const before = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });

    // The same people in another order.
    const same = expectTicket(await setAssignees(admin, ticket.id, [otherSupport.id, support.id]));
    expect(same.events).toHaveLength(2);
    const after = await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(after.updatedAt).toEqual(before.updatedAt);

    // Nobody to nobody.
    const unassigned = await createTicket(requester);
    expect(expectTicket(await setAssignees(support, unassigned.id, [])).events).toHaveLength(1);
  });

  it('allows an empty list only while the ticket is NEW', async () => {
    const ticket = await createTicket(requester);
    expectTicket(await setAssignees(support, ticket.id, [support.id, admin.id]));
    const removed = expectTicket(await setAssignees(support, ticket.id, []));
    expect(removed.assignees).toEqual([]);
    expect(removed.events.at(-1)?.details).toEqual({
      added: [],
      removed: [sam(), ada()].sort((a, b) => a.id - b.id),
      addedGroups: [],
      removedGroups: [],
    });

    const started = await createStartedTicket();
    const error = expectApiError(await setAssignees(support, started.id, []), 409, 'CONFLICT');
    expect(error.message).toBe('A ticket that is being worked on needs at least one assignee.');
    // Replacing the people on a ticket in progress is fine, as long as someone remains.
    const reassigned = expectTicket(await setAssignees(support, started.id, [otherSupport.id]));
    expect(reassigned.assignees).toEqual([sue()]);
  });

  it('refuses anyone who is not an active Support or Admin user with 400', async () => {
    const ticket = await createTicket(requester);
    const inactive = await createTestUser({ role: 'SUPPORT', isActive: false });

    for (const id of [requester.id, inactive.id, 2_000_000_000]) {
      // Even next to a valid person: nothing is saved.
      const error = expectApiError(
        await setAssignees(support, ticket.id, [support.id, id]),
        400,
        'VALIDATION_ERROR',
      );
      expect(error.details?.[0]?.path).toBe('assigneeIds');
    }
    const unchanged = expectTicket(await call(support, 'GET', `/api/tickets/${ticket.id}`));
    expect(unchanged.assignees).toEqual([]);
    expect(unchanged.events).toHaveLength(1);
  });

  it('keeps an assignee whose account was deactivated, so others can still be added', async () => {
    const ticket = await createTicket(requester);
    const leaver = await createTestUser({ role: 'SUPPORT' });
    expectTicket(await setAssignees(support, ticket.id, [leaver.id]));
    await prisma.user.update({ where: { id: leaver.id }, data: { isActive: false } });

    // The page sends the whole list, the deactivated person included.
    const updated = expectTicket(await setAssignees(support, ticket.id, [leaver.id, support.id]));
    expect(idsOf(updated)).toEqual([leaver.id, support.id]);
    expect(updated.events.at(-1)).toMatchObject({
      type: 'ASSIGNEES_CHANGED',
      details: { added: [sam()], removed: [] },
    });
  });

  it('refuses an assignee whose role was changed to Requester, even one already assigned', async () => {
    const ticket = await createTicket(requester);
    const mover = await createTestUser({ role: 'SUPPORT' });
    expectTicket(await setAssignees(support, ticket.id, [mover.id]));
    await prisma.user.update({ where: { id: mover.id }, data: { role: 'REQUESTER' } });

    const error = expectApiError(
      await setAssignees(support, ticket.id, [mover.id, support.id]),
      400,
      'VALIDATION_ERROR',
    );
    expect(error.details?.[0]?.path).toBe('assigneeIds');
    // Removing them works.
    const updated = expectTicket(await setAssignees(support, ticket.id, [support.id]));
    expect(idsOf(updated)).toEqual([support.id]);
  });

  it('validates the body: a list of unique ids', async () => {
    const ticket = await createTicket(requester);
    const duplicate = expectApiError(
      await setAssignees(support, ticket.id, [support.id, support.id]),
      400,
      'VALIDATION_ERROR',
    );
    expect(duplicate.details?.[0]?.path).toBe('assigneeIds');

    // More than the safety bound in one request.
    const tooMany = Array.from({ length: MAX_ASSIGNEES + 1 }, (_, index) => index + 1);
    for (const body of [
      {},
      { assigneeIds: null, groupIds: [] },
      { assigneeIds: support.id, groupIds: [] },
      { assigneeIds: tooMany, groupIds: [] },
      // groupIds is required too, so leaving it out never removes every group.
      { assigneeIds: [support.id] },
      { assigneeIds: [support.id], groupIds: null },
      { assigneeIds: [support.id], groupIds: tooMany },
    ]) {
      expectApiError(
        await call(support, 'PUT', `/api/tickets/${ticket.id}/assignees`, body),
        400,
        'VALIDATION_ERROR',
      );
    }
    // The old endpoint for one assignee is gone.
    expectApiError(
      await call(support, 'POST', `/api/tickets/${ticket.id}/assignee`, {
        assigneeId: support.id,
      }),
      404,
      'NOT_FOUND',
    );
  });

  it('refuses requesters with 403 on their own ticket and 404 on others', async () => {
    const ticket = await createTicket(requester);
    expectApiError(await setAssignees(requester, ticket.id, [support.id]), 403, 'FORBIDDEN');
    expectApiError(await setAssignees(otherRequester, ticket.id, [support.id]), 404, 'NOT_FOUND');
    expect(expectTicket(await call(support, 'GET', `/api/tickets/${ticket.id}`)).assignees).toEqual(
      [],
    );
  });

  it('answers 409 for a closed ticket', async () => {
    const ticket = await createTicket(requester);
    await moveTo(ticket.id, 'CLOSED');
    for (const ids of [[otherSupport.id], [support.id], []]) {
      expectApiError(await setAssignees(admin, ticket.id, ids), 409, 'CONFLICT');
    }
  });

  it('still returns history entries from the time of a single assignee as stored', async () => {
    const ticket = await createTicket(requester);
    // Written the way the old POST /assignee endpoint did.
    const details = { from: null, to: sam() };
    await prisma.ticketEvent.create({
      data: { ticketId: ticket.id, actorId: admin.id, type: 'ASSIGNED', details },
    });

    const found = expectTicket(await call(support, 'GET', `/api/tickets/${ticket.id}`));
    expect(found.events.at(-1)).toMatchObject({
      type: 'ASSIGNED',
      actor: { id: admin.id },
      details,
    });
  });
});

// ---------------------------------------------------------------------------

describe('PATCH /api/tickets/:id', () => {
  const patch = (user: TestUser, id: number, body: Record<string, unknown>) =>
    call(user, 'PATCH', `/api/tickets/${id}`, body);

  it('lets a requester edit title and description while the ticket is NEW', async () => {
    const ticket = await createTicket(requester);
    const edited = expectTicket(
      await patch(requester, ticket.id, { title: 'A better title', description: 'More detail.' }),
    );
    expect(edited.title).toBe('A better title');
    expect(edited.description).toBe('More detail.');
    expect(edited.events.at(-1)).toMatchObject({
      type: 'DETAILS_EDITED',
      details: { fields: ['title', 'description'] },
      actor: { id: requester.id },
    });
  });

  it('refuses a requester once Support has started, and for priority and category', async () => {
    const started = await createStartedTicket();
    expectApiError(
      await patch(requester, started.id, { title: 'Changed my mind' }),
      403,
      'FORBIDDEN',
    );

    const fresh = await createTicket(requester);
    expectApiError(await patch(requester, fresh.id, { priority: 'URGENT' }), 403, 'FORBIDDEN');
    expectApiError(await patch(requester, fresh.id, { categoryId }), 403, 'FORBIDDEN');
    // Nothing was applied from a refused request.
    const same = expectTicket(await call(requester, 'GET', `/api/tickets/${fresh.id}`));
    expect(same.priority).toBe('MEDIUM');
    expect(same.events).toHaveLength(1);
  });

  it('lets Support and Admin edit everything, with one history entry per kind of change', async () => {
    const otherCategory = await createTestCategory({ name: `Other ${uniqueTag()}` });
    const ticket = await createStartedTicket();

    const edited = expectTicket(
      await patch(support, ticket.id, {
        title: 'Support rewrote this',
        priority: 'URGENT',
        categoryId: otherCategory.id,
      }),
    );
    expect(edited.priority).toBe('URGENT');
    expect(edited.category).toEqual({ id: otherCategory.id, name: otherCategory.name });

    const added = edited.events.slice(-3);
    expect(added.map((event) => event.type)).toEqual([
      'DETAILS_EDITED',
      'PRIORITY_CHANGED',
      'CATEGORY_CHANGED',
    ]);
    expect(added[0]?.details).toEqual({ fields: ['title'] });
    expect(added[1]?.details).toEqual({ from: 'MEDIUM', to: 'URGENT' });
    expect(added[2]?.details).toMatchObject({
      to: { id: otherCategory.id, name: otherCategory.name },
    });
    expect(added[2]?.details).toHaveProperty('from.id', categoryId);

    const byAdmin = expectTicket(await patch(admin, ticket.id, { priority: 'LOW' }));
    expect(byAdmin.events.at(-1)).toMatchObject({
      type: 'PRIORITY_CHANGED',
      details: { from: 'URGENT', to: 'LOW' },
      actor: { id: admin.id },
    });
  });

  it('records only real changes; a no-op returns 200 without new events', async () => {
    const ticket = await createTicket(requester, { priority: 'HIGH' });
    const same = expectTicket(
      await patch(support, ticket.id, {
        title: ticket.title,
        description: ticket.description,
        priority: 'HIGH',
        categoryId,
      }),
    );
    expect(same.events).toHaveLength(1);

    // Mixed: only the field that really changed shows up in the entry.
    const mixed = expectTicket(
      await patch(support, ticket.id, { title: ticket.title, description: 'New description.' }),
    );
    expect(mixed.events.at(-1)?.details).toEqual({ fields: ['description'] });
    expect(mixed.events).toHaveLength(2);
  });

  it('refuses an empty body, bad values and an unusable category with 400', async () => {
    const ticket = await createTicket(requester);
    const inactive = await createTestCategory({ isActive: false });

    expectApiError(await patch(support, ticket.id, {}), 400, 'VALIDATION_ERROR');
    expectApiError(await patch(support, ticket.id, { title: 'abc' }), 400, 'VALIDATION_ERROR');
    expectApiError(await patch(support, ticket.id, { priority: 'HUGE' }), 400, 'VALIDATION_ERROR');
    for (const id of [inactive.id, 2_000_000_000]) {
      const error = expectApiError(
        await patch(support, ticket.id, { categoryId: id }),
        400,
        'VALIDATION_ERROR',
      );
      expect(error.details?.[0]?.path).toBe('categoryId');
    }
  });
});

// ---------------------------------------------------------------------------

describe('DELETE /api/tickets/:id', () => {
  it('lets only an admin delete, and removes comments and history with the ticket', async () => {
    const ticket = await createTicket(requester, { title: 'Spam ticket to delete' });
    await moveTo(ticket.id, 'RESOLVED'); // creates comments and events too

    expectApiError(await call(support, 'DELETE', `/api/tickets/${ticket.id}`), 403, 'FORBIDDEN');
    expectApiError(await call(requester, 'DELETE', `/api/tickets/${ticket.id}`), 403, 'FORBIDDEN');
    expect(await prisma.ticket.count({ where: { id: ticket.id } })).toBe(1);

    const response = await call(admin, 'DELETE', `/api/tickets/${ticket.id}`);
    expect(response.status).toBe(204);
    expect(response.body).toBeUndefined();

    expect(await prisma.ticket.count({ where: { id: ticket.id } })).toBe(0);
    expect(await prisma.comment.count({ where: { ticketId: ticket.id } })).toBe(0);
    expect(await prisma.ticketEvent.count({ where: { ticketId: ticket.id } })).toBe(0);

    const audit = await prisma.auditLog.findMany({
      where: { entityType: 'Ticket', entityId: ticket.id },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'TICKET_DELETED',
      actorId: admin.id,
      details: { title: 'Spam ticket to delete' },
    });

    expectApiError(await call(admin, 'GET', `/api/tickets/${ticket.id}`), 404, 'NOT_FOUND');
    expectApiError(await call(admin, 'DELETE', `/api/tickets/${ticket.id}`), 404, 'NOT_FOUND');
  });
});

// ---------------------------------------------------------------------------

describe('GET /api/users/options', () => {
  const optionsSchema = z.array(userOptionSchema);

  it('is only for Support and Admin', async () => {
    expectApiError(await call(requester, 'GET', '/api/users/options'), 403, 'FORBIDDEN');
    expect((await call(support, 'GET', '/api/users/options')).status).toBe(200);
    expect((await call(admin, 'GET', '/api/users/options')).status).toBe(200);
  });

  it('lists active users only, optionally filtered by one or several roles', async () => {
    const inactive = await createTestUser({ role: 'SUPPORT', isActive: false, fullName: 'Gone' });

    const all = optionsSchema.parse((await call(support, 'GET', '/api/users/options')).body);
    const ids = all.map((option) => option.id);
    expect(ids).toEqual(expect.arrayContaining([requester.id, support.id, admin.id]));
    expect(ids).not.toContain(inactive.id);
    // Only what a dropdown needs: no email, no password hash.
    expect(Object.keys(all[0]!).sort()).toEqual(['fullName', 'id', 'role']);

    const supportOnly = optionsSchema.parse(
      (await call(support, 'GET', '/api/users/options?role=SUPPORT')).body,
    );
    expect(supportOnly.every((option) => option.role === 'SUPPORT')).toBe(true);
    expect(supportOnly.map((option) => option.id)).toEqual(
      expect.arrayContaining([support.id, otherSupport.id]),
    );
    expect(supportOnly.map((option) => option.id)).not.toContain(admin.id);

    const staff = optionsSchema.parse(
      (await call(admin, 'GET', '/api/users/options?role=SUPPORT&role=ADMIN')).body,
    );
    expect(staff.map((option) => option.id)).toEqual(
      expect.arrayContaining([support.id, admin.id]),
    );
    expect(staff.map((option) => option.id)).not.toContain(requester.id);

    expectApiError(
      await call(support, 'GET', '/api/users/options?role=BOSS'),
      400,
      'VALIDATION_ERROR',
    );
  });
});
