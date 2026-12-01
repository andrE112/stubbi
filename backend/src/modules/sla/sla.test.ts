// Integration tests for the simple SLA (F-18): the targets admins edit, the deadlines a
// ticket gets, its first response, the "overdue" state and filter, and the SLA figures in
// the reports. The real app on a random port against the test database.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_SLA_TARGETS,
  pageSchema,
  reportOverviewSchema,
  slaState,
  slaTargetListSchema,
  categorySlaListSchema,
  categorySlaSchema,
  ticketDetailSchema,
  ticketListItemSchema,
  type SlaTarget,
  type TicketDetail,
  type TicketPriority,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { eventsSettled } from '../../lib/events.ts';
import {
  buildForm,
  cleanUpTestData,
  createTestCategory,
  createTestUser,
  expectApiError,
  startTestServer,
  trackTicket,
} from '../../test-helpers.ts';
import { responseCompliance, resolutionCompliance } from '../reports/reports.service.ts';

const app = startTestServer();

afterAll(async () => {
  await app.close();
  await cleanUpTestData();
});

type TestUser = Awaited<ReturnType<typeof createTestUser>>;

let ada: TestUser; // Admin
let sam: TestUser; // Support
let rita: TestUser; // Requester
let categoryId: number;

beforeAll(async () => {
  ada = await createTestUser({ role: 'ADMIN', fullName: 'Ada Admin' });
  sam = await createTestUser({ role: 'SUPPORT', fullName: 'Sam Support' });
  rita = await createTestUser({ role: 'REQUESTER', fullName: 'Rita Requester' });
  categoryId = (await createTestCategory()).id;
});

// The targets are one setting for the whole database: put the defaults back after a test
// that changed them, so other test files see what they expect.
async function restoreDefaultTargets() {
  for (const [priority, target] of Object.entries(DEFAULT_SLA_TARGETS)) {
    await prisma.slaTarget.update({
      where: { priority: priority as TicketPriority },
      data: target,
    });
  }
}

afterEach(async () => {
  await eventsSettled();
});

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

function call(user: TestUser, method: string, path: string, body?: unknown) {
  return app.request(method, path, { token: user.token, body });
}

async function createTicket(
  priority: TicketPriority = 'MEDIUM',
  inCategory: number = categoryId,
): Promise<TicketDetail> {
  const response = await call(rita, 'POST', '/api/tickets', {
    title: `SLA test ${randomUUID().slice(0, 8)}`,
    description: 'Something is slow.',
    categoryId: inCategory,
    priority,
  });
  expect(response.status).toBe(201);
  const ticket = ticketDetailSchema.parse(response.body);
  trackTicket(ticket.id);
  return ticket;
}

async function detail(user: TestUser, id: number): Promise<TicketDetail> {
  const response = await call(user, 'GET', `/api/tickets/${id}`);
  expect(response.status).toBe(200);
  return ticketDetailSchema.parse(response.body);
}

async function comment(by: TestUser, id: number, body: string, isInternal = false) {
  const response = await app.request('POST', `/api/tickets/${id}/comments`, {
    token: by.token,
    form: buildForm({ body, isInternal: String(isInternal) }),
  });
  expect(response.status).toBe(201);
}

/** Moves a ticket's creation (and its deadlines with it) this far into the past. */
async function age(id: number, ms: number) {
  const row = await prisma.ticket.findUniqueOrThrow({ where: { id } });
  const back = (date: Date | null) => (date ? new Date(date.getTime() - ms) : null);
  await prisma.ticket.update({
    where: { id },
    data: {
      createdAt: back(row.createdAt)!,
      responseDueAt: back(row.responseDueAt),
      resolutionDueAt: back(row.resolutionDueAt),
    },
  });
}

const listSchema = pageSchema(ticketListItemSchema);

// ---------------------------------------------------------------------------
// The targets
// ---------------------------------------------------------------------------

describe('GET and PUT /api/sla-targets', () => {
  afterEach(restoreDefaultTargets);

  it('lists the four targets, Urgent first, with the defaults', async () => {
    const response = await call(ada, 'GET', '/api/sla-targets');
    expect(response.status).toBe(200);
    expect(slaTargetListSchema.parse(response.body)).toEqual([
      { priority: 'URGENT', responseMinutes: 60, resolutionMinutes: 480 },
      { priority: 'HIGH', responseMinutes: 240, resolutionMinutes: 1440 },
      { priority: 'MEDIUM', responseMinutes: 480, resolutionMinutes: 4320 },
      { priority: 'LOW', responseMinutes: 1440, resolutionMinutes: 7200 },
    ]);
  });

  it('saves new targets for every priority and writes the change to the audit log', async () => {
    const targets = [
      { priority: 'URGENT', responseMinutes: 30, resolutionMinutes: 240 },
      { priority: 'HIGH', responseMinutes: 120, resolutionMinutes: 960 },
      { priority: 'MEDIUM', responseMinutes: 480, resolutionMinutes: 2880 },
      { priority: 'LOW', responseMinutes: 960, resolutionMinutes: 10080 },
    ];
    const response = await call(ada, 'PUT', '/api/sla-targets', { targets });
    expect(response.status).toBe(200);
    expect(slaTargetListSchema.parse(response.body)).toEqual(targets);

    const entry = await prisma.auditLog.findFirst({
      where: { actorId: ada.id, action: 'SLA_TARGETS_UPDATED' },
      orderBy: { id: 'desc' },
    });
    expect(entry).not.toBeNull();
    await prisma.auditLog.deleteMany({ where: { actorId: ada.id, action: 'SLA_TARGETS_UPDATED' } });
  });

  it('refuses targets that make no sense', async () => {
    const good = [
      { priority: 'URGENT', responseMinutes: 60, resolutionMinutes: 480 },
      { priority: 'HIGH', responseMinutes: 240, resolutionMinutes: 1440 },
      { priority: 'MEDIUM', responseMinutes: 480, resolutionMinutes: 4320 },
      { priority: 'LOW', responseMinutes: 1440, resolutionMinutes: 7200 },
    ];
    const bad = [
      good.slice(0, 3), // a priority missing
      [...good.slice(0, 3), { ...good[0]! }], // Urgent twice, Low missing
      [{ ...good[0]!, responseMinutes: 0 }, ...good.slice(1)], // zero
      [{ ...good[0]!, responseMinutes: 1.5 }, ...good.slice(1)], // not whole minutes
      [{ ...good[0]!, responseMinutes: 600 }, ...good.slice(1)], // resolve before respond
      [{ ...good[0]!, resolutionMinutes: 600_000 }, ...good.slice(1)], // more than a year
    ];
    for (const targets of bad) {
      expectApiError(
        await call(ada, 'PUT', '/api/sla-targets', { targets }),
        400,
        'VALIDATION_ERROR',
      );
    }
  });

  it('is for admins only', async () => {
    expectApiError(await call(sam, 'GET', '/api/sla-targets'), 403, 'FORBIDDEN');
    expectApiError(await call(rita, 'PUT', '/api/sla-targets', { targets: [] }), 403, 'FORBIDDEN');
    expectApiError(await app.request('GET', '/api/sla-targets'), 401, 'UNAUTHENTICATED');
  });
});

// ---------------------------------------------------------------------------
// A ticket's deadlines
// ---------------------------------------------------------------------------

describe("a ticket's deadlines", () => {
  afterEach(restoreDefaultTargets);

  it('are its creation time plus the targets of its priority', async () => {
    const ticket = await createTicket('URGENT');
    const created = Date.parse(ticket.createdAt);

    const sla = (await detail(sam, ticket.id)).sla!;
    expect(Date.parse(sla.responseDueAt!) - created).toBe(1 * HOUR);
    expect(Date.parse(sla.resolutionDueAt!) - created).toBe(8 * HOUR);
    expect(sla).toMatchObject({
      firstRespondedAt: null,
      responseOverdue: false,
      resolutionOverdue: false,
    });
  });

  it('are counted from the creation again when the priority changes', async () => {
    const ticket = await createTicket('LOW');
    const created = Date.parse(ticket.createdAt);

    const raised = await call(sam, 'PATCH', `/api/tickets/${ticket.id}`, { priority: 'HIGH' });
    expect(raised.status).toBe(200);
    const sla = ticketDetailSchema.parse(raised.body).sla!;
    expect(Date.parse(sla.responseDueAt!) - created).toBe(4 * HOUR);
    expect(Date.parse(sla.resolutionDueAt!) - created).toBe(24 * HOUR);
  });

  it('make a ticket overdue at once when it is raised after waiting long', async () => {
    const ticket = await createTicket('LOW');
    await age(ticket.id, 3 * HOUR);

    const raised = await call(sam, 'PATCH', `/api/tickets/${ticket.id}`, { priority: 'URGENT' });
    // Three hours old, one hour to respond: late already.
    expect(ticketDetailSchema.parse(raised.body).sla).toMatchObject({
      responseOverdue: true,
      resolutionOverdue: false,
    });
  });

  it('keep a response deadline that was already met when the priority changes', async () => {
    const ticket = await createTicket('LOW');
    await comment(sam, ticket.id, 'Looking into it.');
    const before = (await detail(sam, ticket.id)).sla!;

    const raised = await call(sam, 'PATCH', `/api/tickets/${ticket.id}`, { priority: 'URGENT' });
    const after = ticketDetailSchema.parse(raised.body).sla!;
    expect(after.responseDueAt).toBe(before.responseDueAt);
    // The resolution deadline is still running, so it follows the new priority.
    expect(Date.parse(after.resolutionDueAt!) - Date.parse(ticket.createdAt)).toBe(8 * HOUR);
  });

  it('come from the targets at the time of creation: later edits change only new tickets', async () => {
    const before = await createTicket('MEDIUM');

    await call(ada, 'PUT', '/api/sla-targets', {
      targets: [
        { priority: 'URGENT', responseMinutes: 60, resolutionMinutes: 480 },
        { priority: 'HIGH', responseMinutes: 240, resolutionMinutes: 1440 },
        { priority: 'MEDIUM', responseMinutes: 30, resolutionMinutes: 60 },
        { priority: 'LOW', responseMinutes: 1440, resolutionMinutes: 7200 },
      ],
    });
    const after = await createTicket('MEDIUM');

    const dueIn = (ticket: TicketDetail, sla: TicketDetail['sla']) =>
      Date.parse(sla!.responseDueAt!) - Date.parse(ticket.createdAt);
    expect(dueIn(before, (await detail(sam, before.id)).sla)).toBe(8 * HOUR);
    expect(dueIn(after, (await detail(sam, after.id)).sla)).toBe(30 * MINUTE);
  });
});

// ---------------------------------------------------------------------------
// A category's own table (ADR-013)
// ---------------------------------------------------------------------------

/** A fast table, clearly different from the defaults: Urgent 15 min / 4 h and so on. */
const FAST: SlaTarget[] = [
  { priority: 'URGENT', responseMinutes: 15, resolutionMinutes: 240 },
  { priority: 'HIGH', responseMinutes: 60, resolutionMinutes: 480 },
  { priority: 'MEDIUM', responseMinutes: 240, resolutionMinutes: 1440 },
  { priority: 'LOW', responseMinutes: 480, resolutionMinutes: 4320 },
];

/** A test category that already has the fast table. */
async function fastCategory() {
  const category = await createTestCategory();
  await prisma.categorySlaTarget.createMany({
    data: FAST.map((target) => ({ ...target, categoryId: category.id })),
  });
  return category;
}

describe('a category with its own SLA table', () => {
  it('is set, listed, replaced and removed by an admin, each change in the audit log', async () => {
    const security = await createTestCategory();
    const path = `/api/sla-targets/categories/${security.id}`;
    const listed = async () =>
      categorySlaListSchema
        .parse((await call(ada, 'GET', '/api/sla-targets/categories')).body)
        .find((entry) => entry.category.id === security.id);
    expect(await listed()).toBeUndefined();

    const set = await call(ada, 'PUT', path, { targets: FAST });
    expect(set.status).toBe(200);
    expect(categorySlaSchema.parse(set.body)).toEqual({
      category: { id: security.id, name: security.name, isActive: true },
      targets: FAST,
    });
    expect((await listed())?.targets).toEqual(FAST);

    const slower = FAST.map((target) => ({
      ...target,
      resolutionMinutes: target.resolutionMinutes * 2,
    }));
    await call(ada, 'PUT', path, { targets: slower });
    expect((await listed())?.targets).toEqual(slower);

    const removed = await call(ada, 'DELETE', path);
    expect(removed.status).toBe(204);
    expect(await listed()).toBeUndefined();
    // Removing it again changes nothing.
    expect((await call(ada, 'DELETE', path)).status).toBe(204);

    const entries = await prisma.auditLog.findMany({
      where: { entityType: 'Category', entityId: security.id, action: 'SLA_TARGETS_UPDATED' },
      orderBy: { id: 'asc' },
    });
    expect(entries.map((entry) => entry.details)).toEqual([
      { category: security.name, before: null, after: FAST },
      { category: security.name, before: FAST, after: slower },
      { category: security.name, before: slower, after: null },
    ]);
  });

  it('follows the rules of the default table, and is for admins only', async () => {
    const other = await createTestCategory();
    const path = `/api/sla-targets/categories/${other.id}`;
    for (const targets of [
      FAST.slice(0, 3),
      [{ ...FAST[0]!, responseMinutes: 300 }, ...FAST.slice(1)],
    ]) {
      expectApiError(await call(ada, 'PUT', path, { targets }), 400, 'VALIDATION_ERROR');
    }
    expectApiError(
      await call(ada, 'PUT', '/api/sla-targets/categories/999999', { targets: FAST }),
      404,
      'NOT_FOUND',
    );
    expectApiError(await call(sam, 'GET', '/api/sla-targets/categories'), 403, 'FORBIDDEN');
    expectApiError(await call(sam, 'PUT', path, { targets: FAST }), 403, 'FORBIDDEN');
    expectApiError(await call(rita, 'DELETE', path), 403, 'FORBIDDEN');
    expectApiError(await app.request('GET', '/api/sla-targets/categories'), 401, 'UNAUTHENTICATED');
  });

  it("gives the category's tickets its times; other categories keep the default table", async () => {
    const fast = await fastCategory();
    const inFast = await createTicket('URGENT', fast.id);
    const elsewhere = await createTicket('URGENT');
    const dueIn = async (ticket: TicketDetail) => {
      const sla = (await detail(sam, ticket.id)).sla!;
      const created = Date.parse(ticket.createdAt);
      return [Date.parse(sla.responseDueAt!) - created, Date.parse(sla.resolutionDueAt!) - created];
    };
    expect(await dueIn(inFast)).toEqual([15 * MINUTE, 4 * HOUR]);
    expect(await dueIn(elsewhere)).toEqual([1 * HOUR, 8 * HOUR]);
  });

  it('recalculates the deadlines from the creation when the category changes', async () => {
    const fast = await fastCategory();
    const ticket = await createTicket('MEDIUM');
    await age(ticket.id, 5 * HOUR);
    const created = Date.parse((await detail(sam, ticket.id)).createdAt);

    // Medium in the fast table: 4 h to respond. Five hours old: late at once.
    const moved = await call(sam, 'PATCH', `/api/tickets/${ticket.id}`, { categoryId: fast.id });
    expect(moved.status).toBe(200);
    const sla = ticketDetailSchema.parse(moved.body).sla!;
    expect(Date.parse(sla.responseDueAt!) - created).toBe(4 * HOUR);
    expect(Date.parse(sla.resolutionDueAt!) - created).toBe(24 * HOUR);
    expect(sla.responseOverdue).toBe(true);

    // Back to the old category: the default table's Medium again.
    const back = await call(sam, 'PATCH', `/api/tickets/${ticket.id}`, { categoryId });
    const backSla = ticketDetailSchema.parse(back.body).sla!;
    expect(Date.parse(backSla.responseDueAt!) - created).toBe(8 * HOUR);
  });

  it('works out a priority and category change made together once, with both', async () => {
    const fast = await fastCategory();
    const ticket = await createTicket('LOW');
    await comment(sam, ticket.id, 'On it.');
    const before = (await detail(sam, ticket.id)).sla!;

    const changed = await call(sam, 'PATCH', `/api/tickets/${ticket.id}`, {
      categoryId: fast.id,
      priority: 'URGENT',
    });
    const after = ticketDetailSchema.parse(changed.body).sla!;
    // The response deadline was met already and stays; the resolution follows Urgent in
    // the fast table (4 h).
    expect(after.responseDueAt).toBe(before.responseDueAt);
    expect(Date.parse(after.resolutionDueAt!) - Date.parse(ticket.createdAt)).toBe(4 * HOUR);
  });
});

// ---------------------------------------------------------------------------
// The first response
// ---------------------------------------------------------------------------

describe('the first response', () => {
  it('is the first public reply by Support or Admin', async () => {
    const ticket = await createTicket();

    // The requester's own comment and an internal note don't count.
    await comment(rita, ticket.id, 'Any news?');
    await comment(sam, ticket.id, 'Probably the cache.', true);
    expect((await detail(sam, ticket.id)).sla!.firstRespondedAt).toBeNull();

    await comment(sam, ticket.id, 'We are on it.');
    const first = (await detail(sam, ticket.id)).sla!.firstRespondedAt;
    expect(first).not.toBeNull();

    // A later reply doesn't move it.
    await comment(ada, ticket.id, 'Me too.');
    expect((await detail(sam, ticket.id)).sla!.firstRespondedAt).toBe(first);
  });

  it('can be the note written with a status change, but not the change alone', async () => {
    const ticket = await createTicket();

    await call(sam, 'POST', `/api/tickets/${ticket.id}/status`, { status: 'IN_PROGRESS' });
    expect((await detail(sam, ticket.id)).sla!.firstRespondedAt).toBeNull();

    await call(sam, 'POST', `/api/tickets/${ticket.id}/status`, {
      status: 'WAITING_ON_REQUESTER',
      comment: 'Which browser do you use?',
    });
    expect((await detail(sam, ticket.id)).sla!.firstRespondedAt).not.toBeNull();
  });

  it('does not come from a Support user answering their own ticket', async () => {
    const response = await call(sam, 'POST', '/api/tickets', {
      title: `SLA own ${randomUUID().slice(0, 8)}`,
      description: 'My own laptop.',
      categoryId,
    });
    const own = ticketDetailSchema.parse(response.body);
    trackTicket(own.id);

    await comment(sam, own.id, 'Adding a detail.');
    expect((await detail(ada, own.id)).sla!.firstRespondedAt).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Overdue
// ---------------------------------------------------------------------------

describe('overdue', () => {
  it('is worked out from the deadlines, the response and the status', () => {
    const now = new Date('2026-11-15T12:00:00Z');
    const past = new Date('2026-11-15T11:00:00Z');
    const future = new Date('2026-11-15T13:00:00Z');
    const base = {
      status: 'IN_PROGRESS' as const,
      responseDueAt: past,
      resolutionDueAt: future,
      firstRespondedAt: null,
    };

    expect(slaState(base, now)).toMatchObject({ responseOverdue: true, resolutionOverdue: false });
    // Answered (late or not): the response is no longer overdue.
    expect(slaState({ ...base, firstRespondedAt: future }, now).responseOverdue).toBe(false);
    expect(slaState({ ...base, resolutionDueAt: past }, now).resolutionOverdue).toBe(true);
    // A resolved or closed ticket is never overdue: its clock has stopped.
    for (const status of ['RESOLVED', 'CLOSED'] as const) {
      expect(slaState({ ...base, status, resolutionDueAt: past }, now)).toMatchObject({
        responseOverdue: false,
        resolutionOverdue: false,
      });
    }
    // Waiting on the requester does not pause the clock.
    expect(slaState({ ...base, status: 'WAITING_ON_REQUESTER' }, now).responseOverdue).toBe(true);
    // No deadlines at all: never overdue.
    expect(slaState({ ...base, responseDueAt: null, resolutionDueAt: null }, now)).toMatchObject({
      responseOverdue: false,
      resolutionOverdue: false,
    });
  });

  it('can be filtered for by Support, and shows in the lists', async () => {
    const late = await createTicket('URGENT');
    await age(late.id, 2 * HOUR);
    const fine = await createTicket('URGENT');

    const response = await call(sam, 'GET', '/api/tickets?overdue=true&pageSize=100');
    const items = listSchema.parse(response.body).items;
    expect(items.map((item) => item.id)).toContain(late.id);
    expect(items.map((item) => item.id)).not.toContain(fine.id);
    expect(items.every((item) => item.sla!.responseOverdue || item.sla!.resolutionOverdue)).toBe(
      true,
    );
  });

  it('is hidden from requesters: no deadlines for them, and the filter changes nothing', async () => {
    const late = await createTicket('URGENT');
    await age(late.id, 2 * HOUR);

    expect((await detail(rita, late.id)).sla).toBeNull();
    const all = listSchema.parse((await call(rita, 'GET', '/api/tickets?pageSize=100')).body);
    const filtered = listSchema.parse(
      (await call(rita, 'GET', '/api/tickets?overdue=true&pageSize=100')).body,
    );
    expect(filtered.total).toBe(all.total);
    expect(filtered.items.every((item) => item.sla === null)).toBe(true);
  });

  it('is counted in the admin overview', async () => {
    const overview = async () =>
      reportOverviewSchema.parse((await call(ada, 'GET', '/api/reports/overview')).body).overdue;
    const before = await overview();

    const late = await createTicket('URGENT');
    // Past both deadlines: counted once in the total, and in each kind.
    await age(late.id, 9 * HOUR);

    const after = await overview();
    expect(after.total - before.total).toBe(1);
    expect(after.response - before.response).toBe(1);
    expect(after.resolution - before.resolution).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Compliance in the reports
// ---------------------------------------------------------------------------

describe('SLA compliance', () => {
  const now = new Date('2026-11-15T12:00:00Z');
  const at = (time: string) => new Date(`2026-11-15T${time}:00Z`);

  it('counts first responses on time and late, and open tickets past the deadline as late', () => {
    expect(
      responseCompliance(
        [
          // On time, and exactly at the deadline.
          { status: 'CLOSED', responseDueAt: at('10:00'), firstRespondedAt: at('09:00') },
          { status: 'CLOSED', responseDueAt: at('10:00'), firstRespondedAt: at('10:00') },
          // Late.
          { status: 'IN_PROGRESS', responseDueAt: at('10:00'), firstRespondedAt: at('11:00') },
          // Still nobody answered, still open, deadline passed: late too.
          { status: 'NEW', responseDueAt: at('10:00'), firstRespondedAt: null },
          // Not counted: the deadline is still ahead, the ticket was closed without an
          // answer (a duplicate), or it has no deadlines.
          { status: 'NEW', responseDueAt: at('13:00'), firstRespondedAt: null },
          { status: 'CLOSED', responseDueAt: at('10:00'), firstRespondedAt: null },
          { status: 'NEW', responseDueAt: null, firstRespondedAt: null },
        ],
        now,
      ),
    ).toEqual({ onTime: 2, late: 2 });
  });

  it('counts resolutions on time and late', () => {
    expect(
      resolutionCompliance([
        { resolvedAt: at('09:00'), resolutionDueAt: at('10:00') },
        { resolvedAt: at('11:00'), resolutionDueAt: at('10:00') },
        { resolvedAt: at('11:00'), resolutionDueAt: null },
      ]),
    ).toEqual({ onTime: 1, late: 1 });
  });
});
