// Team queues (F-24): a category sends its new tickets to a team (a group), the team's
// members see them in "My teams' queue" until someone takes one.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  categorySchema,
  groupSchema,
  pageSchema,
  ticketDetailSchema,
  ticketListItemSchema,
} from '@stubbi/shared';
import type { TicketDetail } from '@stubbi/shared';
import { prisma } from '../../db.ts';
import {
  cleanUpTestData,
  createTestCategory,
  createTestGroup,
  createTestUser,
  expectApiError,
  startTestServer,
  trackTicket,
} from '../../test-helpers.ts';

const app = startTestServer();

afterAll(async () => {
  await app.close();
  await cleanUpTestData();
});

type TestUser = Awaited<ReturnType<typeof createTestUser>>;

let ada: TestUser; // Admin
let nina: TestUser; // Support, in the network team
let nils: TestUser; // Support, in the network team too
let otto: TestUser; // Support, not in the team
let rita: TestUser; // Requester
let teamId: number;
let routed: { id: number; name: string }; // a category with the network team
let plain: { id: number; name: string }; // a category without a team

beforeAll(async () => {
  ada = await createTestUser({ role: 'ADMIN', fullName: 'Ada Admin' });
  nina = await createTestUser({ role: 'SUPPORT', fullName: 'Nina Network' });
  nils = await createTestUser({ role: 'SUPPORT', fullName: 'Nils Network' });
  otto = await createTestUser({ role: 'SUPPORT', fullName: 'Otto Outside' });
  rita = await createTestUser({ role: 'REQUESTER', fullName: 'Rita Requester' });
  teamId = (
    await createTestGroup({ name: `Network ${randomUUID()}`, memberIds: [nina.id, nils.id] })
  ).id;
  routed = await createTestCategory({ name: `Wi-Fi ${randomUUID()}` });
  plain = await createTestCategory({ name: `Misc ${randomUUID()}` });
  const response = await call(ada, 'PATCH', `/api/categories/${routed.id}`, { teamId });
  expect(response.status).toBe(200);
});

function call(user: TestUser, method: string, path: string, body?: unknown) {
  return app.request(method, path, { token: user.token, body });
}

async function newTicket(categoryId: number, title = 'The Wi-Fi drops'): Promise<TicketDetail> {
  const response = await call(rita, 'POST', '/api/tickets', {
    title,
    description: 'Every few minutes.',
    categoryId,
  });
  expect(response.status).toBe(201);
  const ticket = ticketDetailSchema.parse(response.body);
  trackTicket(ticket.id);
  return ticket;
}

async function queueOf(user: TestUser): Promise<number[]> {
  const response = await call(user, 'GET', '/api/tickets?assignee=queue&pageSize=100');
  expect(response.status).toBe(200);
  return ticketPageSchema.parse(response.body).items.map((ticket) => ticket.id);
}

const ticketPageSchema = pageSchema(ticketListItemSchema);

const take = (user: TestUser, id: number) => call(user, 'POST', `/api/tickets/${id}/take`);

describe('a category with a team', () => {
  it('shows its team to Support and Admin only', async () => {
    const asStaff = await call(nina, 'GET', '/api/categories');
    const forStaff = categorySchema
      .array()
      .parse(asStaff.body)
      .find((c) => c.id === routed.id);
    expect(forStaff?.team).toMatchObject({ id: teamId });

    const asRequester = await call(rita, 'GET', '/api/categories');
    const forRequester = categorySchema
      .array()
      .parse(asRequester.body)
      .find((c) => c.id === routed.id);
    expect(forRequester?.team).toBeNull();
  });

  it('sends a new ticket to the team, noted in the history as done by the system', async () => {
    const ticket = await newTicket(routed.id);
    expect(ticket.groups.map((group) => group.id)).toEqual([teamId]);
    expect(ticket.assignees).toEqual([]);
    expect(ticket.events.at(-1)).toMatchObject({
      type: 'ASSIGNEES_CHANGED',
      actor: null,
      details: { addedGroups: [{ id: teamId }] },
    });

    // A category without a team leaves the ticket unassigned, as before.
    expect((await newTicket(plain.id)).groups).toEqual([]);
  });

  it('does not route to a deactivated team, and only accepts active groups as a team', async () => {
    const sleeping = await createTestGroup({ name: `Sleeping ${randomUUID()}`, memberIds: [] });
    expectApiError(
      await call(ada, 'PATCH', `/api/categories/${plain.id}`, { teamId: 2_000_000_000 }),
      400,
      'VALIDATION_ERROR',
    );
    const category = await createTestCategory({ name: `Printers ${randomUUID()}` });
    expect(
      (await call(ada, 'PATCH', `/api/categories/${category.id}`, { teamId: sleeping.id })).status,
    ).toBe(200);
    await prisma.group.update({ where: { id: sleeping.id }, data: { isActive: false } });

    // Its team was deactivated since: the category keeps it, but a new ticket stays unassigned.
    expect(
      (await call(ada, 'PATCH', `/api/categories/${category.id}`, { name: `P ${randomUUID()}` }))
        .status,
    ).toBe(200);
    expect((await newTicket(category.id)).groups).toEqual([]);
    // A deactivated group can't become a team.
    expectApiError(
      await call(ada, 'PATCH', `/api/categories/${plain.id}`, { teamId: sleeping.id }),
      400,
      'VALIDATION_ERROR',
    );
    // Only admins set teams.
    expectApiError(
      await call(nina, 'PATCH', `/api/categories/${plain.id}`, { teamId }),
      403,
      'FORBIDDEN',
    );
  });
});

describe("my teams' queue", () => {
  it("lists the team members their team's untaken active tickets, until one is taken", async () => {
    const ticket = await newTicket(routed.id);
    expect(await queueOf(nina)).toContain(ticket.id);
    expect(await queueOf(nils)).toContain(ticket.id);
    expect(await queueOf(otto)).not.toContain(ticket.id);
    expect(await queueOf(rita)).toEqual([]);

    // The group's queue size counts it.
    const groups = groupSchema.array().parse((await call(nina, 'GET', '/api/groups')).body);
    expect(groups.find((group) => group.id === teamId)!.queueSize).toBeGreaterThanOrEqual(1);

    // Nina takes it: she is assigned, the team stays, and it leaves both queues.
    expect(
      ticketDetailSchema.parse((await call(nina, 'GET', `/api/tickets/${ticket.id}`)).body).actions
        .canTake,
    ).toBe(true);
    const taken = ticketDetailSchema.parse((await take(nina, ticket.id)).body);
    expect(taken.assignees.map((person) => person.id)).toEqual([nina.id]);
    expect(taken.groups.map((group) => group.id)).toEqual([teamId]);
    expect(taken.actions.canTake).toBe(false);
    expect(await queueOf(nina)).not.toContain(ticket.id);
    expect(await queueOf(nils)).not.toContain(ticket.id);

    // Nils was a moment too late: he is told who has it.
    const late = await take(nils, ticket.id);
    expectApiError(late, 409, 'CONFLICT');
    expect(JSON.stringify(late.body)).toContain('Nina Network');
  });

  it('loses a ticket once someone starts work on it, or once it is resolved', async () => {
    const started = await newTicket(routed.id);
    const response = await call(nils, 'POST', `/api/tickets/${started.id}/status`, {
      status: 'IN_PROGRESS',
    });
    expect(ticketDetailSchema.parse(response.body).assignees.map((p) => p.id)).toEqual([nils.id]);
    expect(await queueOf(nina)).not.toContain(started.id);

    // Resolved by someone outside the team who removed nobody: no longer active, not queued.
    const resolved = await newTicket(routed.id);
    await prisma.ticket.update({ where: { id: resolved.id }, data: { status: 'RESOLVED' } });
    expect(await queueOf(nina)).not.toContain(resolved.id);
  });

  it('leaves a ticket unassigned when its team has no members', async () => {
    const empty = await createTestGroup({ name: `Empty ${randomUUID()}`, memberIds: [] });
    const category = await createTestCategory({ name: `Phones ${randomUUID()}` });
    await call(ada, 'PATCH', `/api/categories/${category.id}`, { teamId: empty.id });
    // Otherwise it would have a group (so not "Unassigned") and be in nobody's queue.
    expect((await newTicket(category.id)).groups).toEqual([]);
  });

  it('lists the most urgent first, and among equals the one waiting longest', async () => {
    const older = await newTicket(routed.id, 'Older');
    const newer = await newTicket(routed.id, 'Newer');
    const response = await call(
      nina,
      'GET',
      '/api/tickets?assignee=queue&sort=priority&order=desc&pageSize=100',
    );
    const ids = ticketPageSchema.parse(response.body).items.map((ticket) => ticket.id);
    expect(ids.indexOf(older.id)).toBeLessThan(ids.indexOf(newer.id));
  });

  it('is only for Support and Admin, and not for closed tickets', async () => {
    const ticket = await newTicket(routed.id);
    expectApiError(await take(rita, ticket.id), 403, 'FORBIDDEN');
    await call(otto, 'POST', `/api/tickets/${ticket.id}/status`, {
      status: 'CLOSED',
      closeReason: 'DUPLICATE',
    });
    expectApiError(await take(otto, ticket.id), 409, 'CONFLICT');
    // Anyone outside the team may still take a ticket nobody is on (Support sees all tickets).
    const other = await newTicket(plain.id);
    expect((await take(otto, other.id)).status).toBe(200);
  });
});
