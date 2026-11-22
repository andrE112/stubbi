// Integration tests for the profile statistics (F-22): GET /api/users/:id/stats.
// Each test makes its own people, so the numbers it checks are exactly its own tickets'.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  requesterStatsSchema,
  staffStatsSchema,
  STATS_WEEKS,
  ticketDetailSchema,
  type TicketDetail,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import {
  buildForm,
  cleanUpTestData,
  createTestCategory,
  createTestGroup,
  createTestUser,
  expectApiError,
  startTestServer,
  trackTicket,
} from '../../test-helpers.ts';
import { closeStaleResolvedTickets } from '../tickets/tickets.service.ts';
import { countPerWeek } from './stats.service.ts';

const app = startTestServer();

afterAll(async () => {
  await app.close();
  await cleanUpTestData();
});

type TestUser = Awaited<ReturnType<typeof createTestUser>>;

let admin: TestUser;
let categoryId: number;

beforeAll(async () => {
  admin = await createTestUser({ role: 'ADMIN', fullName: 'Ada Admin' });
  categoryId = (await createTestCategory()).id;
});

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function call(user: TestUser, method: string, path: string, body?: unknown) {
  return app.request(method, path, { token: user.token, body });
}

async function createTicket(requester: TestUser): Promise<TicketDetail> {
  const response = await call(requester, 'POST', '/api/tickets', {
    title: `Stats ticket ${randomUUID().slice(0, 8)}`,
    description: 'Something does not work.',
    categoryId,
  });
  expect(response.status).toBe(201);
  const ticket = ticketDetailSchema.parse(response.body);
  trackTicket(ticket.id);
  return ticket;
}

async function setStatus(user: TestUser, id: number, status: string, extra = {}) {
  const response = await call(user, 'POST', `/api/tickets/${id}/status`, { status, ...extra });
  expect(response.status).toBe(200);
}

function assign(id: number, assigneeIds: number[], groupIds: number[] = []) {
  return call(admin, 'PUT', `/api/tickets/${id}/assignees`, { assigneeIds, groupIds });
}

function resolve(user: TestUser, id: number) {
  return setStatus(user, id, 'RESOLVED', { comment: 'Fixed it.' });
}

function comment(user: TestUser, id: number, body: string, isInternal: boolean) {
  return app.request('POST', `/api/tickets/${id}/comments`, {
    token: user.token,
    form: buildForm({ body, isInternal: String(isInternal) }),
  });
}

async function statsOf(viewer: TestUser, user: TestUser) {
  const response = await call(viewer, 'GET', `/api/users/${user.id}/stats`);
  expect(response.status).toBe(200);
  return response.body;
}

// ---------------------------------------------------------------------------
// Who may see what
// ---------------------------------------------------------------------------

describe('who may see the statistics', () => {
  let support: TestUser;
  let otherSupport: TestUser;
  let requester: TestUser;

  beforeAll(async () => {
    support = await createTestUser({ role: 'SUPPORT' });
    otherSupport = await createTestUser({ role: 'SUPPORT' });
    requester = await createTestUser({ role: 'REQUESTER' });
  });

  it('shows everyone their own: staff numbers for Support, requester numbers for requesters', async () => {
    expect(staffStatsSchema.parse(await statsOf(support, support)).user.id).toBe(support.id);
    expect(requesterStatsSchema.parse(await statsOf(requester, requester)).kind).toBe('requester');
    expect(staffStatsSchema.parse(await statsOf(admin, admin)).kind).toBe('staff');
  });

  it("shows an admin anyone's", async () => {
    expect(staffStatsSchema.parse(await statsOf(admin, support)).user.id).toBe(support.id);
    expect(requesterStatsSchema.parse(await statsOf(admin, requester)).user.id).toBe(requester.id);
  });

  it("refuses someone else's to Support and requesters (403), and unknown people (404)", async () => {
    expectApiError(
      await call(support, 'GET', `/api/users/${otherSupport.id}/stats`),
      403,
      'FORBIDDEN',
    );
    expectApiError(
      await call(requester, 'GET', `/api/users/${support.id}/stats`),
      403,
      'FORBIDDEN',
    );
    expectApiError(await call(admin, 'GET', '/api/users/999999999/stats'), 404, 'NOT_FOUND');
    expect((await app.request('GET', `/api/users/${support.id}/stats`)).status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// Support and Admin
// ---------------------------------------------------------------------------

describe('staff statistics', () => {
  it('counts tickets on them now by status, personally or through a group', async () => {
    const support = await createTestUser({ role: 'SUPPORT' });
    const requester = await createTestUser({ role: 'REQUESTER' });
    const group = await createTestGroup({ memberIds: [support.id] });

    const personal = await createTicket(requester);
    expect((await assign(personal.id, [support.id])).status).toBe(200);
    const viaGroup = await createTicket(requester);
    expect((await assign(viaGroup.id, [], [group.id])).status).toBe(200);
    await setStatus(support, viaGroup.id, 'IN_PROGRESS');
    await createTicket(requester); // Nobody's: not counted.

    const stats = staffStatsSchema.parse(await statsOf(support, support));
    expect(stats.active).toMatchObject({
      total: 2,
      NEW: 1,
      IN_PROGRESS: 1,
      WAITING_ON_REQUESTER: 0,
    });
    expect(stats.active.oldestCreatedAt).toBe(personal.createdAt);
  });

  it('credits whoever was on the ticket when it was resolved or closed, whoever pressed the button', async () => {
    const support = await createTestUser({ role: 'SUPPORT' });
    const colleague = await createTestUser({ role: 'SUPPORT' });
    const requester = await createTestUser({ role: 'REQUESTER' });
    const group = await createTestGroup({ memberIds: [support.id, colleague.id] });

    // Through the group, resolved by the colleague, confirmed by the requester.
    const confirmed = await createTicket(requester);
    await assign(confirmed.id, [], [group.id]);
    await setStatus(colleague, confirmed.id, 'IN_PROGRESS');
    await resolve(colleague, confirmed.id);
    await setStatus(requester, confirmed.id, 'CLOSED');

    // Personally assigned, closed as a duplicate by the admin.
    const duplicate = await createTicket(requester);
    await assign(duplicate.id, [support.id]);
    await setStatus(admin, duplicate.id, 'CLOSED', {
      closeReason: 'DUPLICATE',
      comment: 'Same as another ticket.',
    });

    // Resolved by them, then reopened by the requester: still counted as resolved, once.
    const reopened = await createTicket(requester);
    await assign(reopened.id, [support.id]);
    await setStatus(support, reopened.id, 'IN_PROGRESS');
    await resolve(support, reopened.id);
    await setStatus(requester, reopened.id, 'IN_PROGRESS', { comment: 'Still broken.' });
    await resolve(support, reopened.id);

    const stats = staffStatsSchema.parse(await statsOf(support, support));
    expect(stats.resolved).toEqual({ total: 2, reopened: 1 });
    expect(stats.closed).toEqual({
      total: 2,
      solvedConfirmed: 1,
      solvedAutomatically: 0,
      duplicate: 1,
      invalid: 0,
      cancelled: 0,
    });
    // The colleague was on the group ticket too.
    const colleagueStats = staffStatsSchema.parse(await statsOf(admin, colleague));
    expect(colleagueStats.resolved.total).toBe(1);
    expect(colleagueStats.closed.solvedConfirmed).toBe(1);
    // The closed tickets fall into this week, the last bar of the chart.
    expect(stats.activity.closedPerWeek).toHaveLength(STATS_WEEKS);
    expect(stats.activity.closedPerWeek.at(-1)!.count).toBe(2);
  });

  it('keeps past numbers when someone leaves the group later', async () => {
    const support = await createTestUser({ role: 'SUPPORT' });
    const requester = await createTestUser({ role: 'REQUESTER' });
    const group = await createTestGroup({ memberIds: [support.id] });

    // Someone else starts the work (and so is assigned personally): this person is on the
    // ticket only through the group.
    const starter = await createTestUser({ role: 'SUPPORT' });
    const ticket = await createTicket(requester);
    await assign(ticket.id, [], [group.id]);
    await setStatus(starter, ticket.id, 'IN_PROGRESS');
    await resolve(support, ticket.id);

    // They leave the group; the ticket then closes by itself after 7 days.
    await prisma.groupMember.deleteMany({ where: { groupId: group.id, userId: support.id } });
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: { resolvedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) },
    });
    await closeStaleResolvedTickets();

    const stats = staffStatsSchema.parse(await statsOf(support, support));
    // They were on it when it was resolved, but no longer when it closed.
    expect(stats.resolved.total).toBe(1);
    expect(stats.closed.total).toBe(0);
    expect(stats.active.total).toBe(0);
  });

  it('tells a solution closed by the system apart from one the requester confirmed', async () => {
    const support = await createTestUser({ role: 'SUPPORT' });
    const requester = await createTestUser({ role: 'REQUESTER' });
    const ticket = await createTicket(requester);
    await assign(ticket.id, [support.id]);
    await setStatus(support, ticket.id, 'IN_PROGRESS');
    await resolve(support, ticket.id);
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: { resolvedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) },
    });
    await closeStaleResolvedTickets();

    const stats = staffStatsSchema.parse(await statsOf(support, support));
    expect(stats.closed).toMatchObject({ total: 1, solvedConfirmed: 0, solvedAutomatically: 1 });
  });

  it('averages the time to the first reply and to the solution, and counts what they wrote', async () => {
    const support = await createTestUser({ role: 'SUPPORT' });
    const requester = await createTestUser({ role: 'REQUESTER' });
    const ticket = await createTicket(requester);
    await assign(ticket.id, [support.id]);
    await setStatus(support, ticket.id, 'IN_PROGRESS');
    // The ticket "was created" 10 hours ago.
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: { createdAt: new Date(Date.now() - 10 * 60 * 60 * 1000) },
    });
    // The requester's own comment is not a reply; the internal note is not public.
    expect((await comment(requester, ticket.id, 'Any news?', false)).status).toBe(201);
    expect((await comment(support, ticket.id, 'Looks like the driver.', true)).status).toBe(201);
    expect((await comment(support, ticket.id, 'Working on it.', false)).status).toBe(201);
    await resolve(support, ticket.id);

    const stats = staffStatsSchema.parse(await statsOf(support, support));
    expect(stats.speed.firstReplyHours).toBeCloseTo(10, 0);
    expect(stats.speed.resolutionHours).toBeCloseTo(10, 0);
    // The reply and the solution note are public; the note is internal.
    expect(stats.activity).toMatchObject({ publicReplies: 2, internalNotes: 1 });
  });

  it('averages first replies over the tickets they are on now, resolved and closed, each once', async () => {
    const support = await createTestUser({ role: 'SUPPORT' });
    const colleague = await createTestUser({ role: 'SUPPORT' });
    const requester = await createTestUser({ role: 'REQUESTER' });
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000);
    const createdHoursAgo = (id: number, hours: number) =>
      prisma.ticket.update({ where: { id }, data: { createdAt: hoursAgo(hours) } });

    // On it now: replied 2 hours after it was created.
    const active = await createTicket(requester);
    await assign(active.id, [support.id]);
    await setStatus(support, active.id, 'IN_PROGRESS');
    await createdHoursAgo(active.id, 2);
    expect((await comment(support, active.id, 'Looking at it.', false)).status).toBe(201);

    // Resolved by them, reopened, and so on it now as well: must count once (8 hours).
    const reopened = await createTicket(requester);
    await assign(reopened.id, [support.id]);
    await setStatus(support, reopened.id, 'IN_PROGRESS');
    await createdHoursAgo(reopened.id, 8);
    expect((await comment(support, reopened.id, 'Try a restart.', false)).status).toBe(201);
    await resolve(support, reopened.id);
    await setStatus(requester, reopened.id, 'IN_PROGRESS', { comment: 'Still broken.' });

    // Closed as a duplicate while they were on it (6 hours).
    const closed = await createTicket(requester);
    await assign(closed.id, [support.id]);
    await createdHoursAgo(closed.id, 6);
    expect((await comment(support, closed.id, 'Same as the other one.', false)).status).toBe(201);
    await setStatus(admin, closed.id, 'CLOSED', {
      closeReason: 'DUPLICATE',
      comment: 'Duplicate.',
    });

    // Someone else's ticket doesn't count (20 hours).
    const others = await createTicket(requester);
    await assign(others.id, [colleague.id]);
    await createdHoursAgo(others.id, 20);
    expect((await comment(colleague, others.id, 'Mine.', false)).status).toBe(201);

    const stats = staffStatsSchema.parse(await statsOf(support, support));
    expect(stats.active.total).toBe(2);
    expect(stats.resolved).toEqual({ total: 1, reopened: 1 });
    expect(stats.closed.duplicate).toBe(1);
    // (2 + 8 + 6) / 3; the reopened ticket counted twice would give 6.
    expect(stats.speed.firstReplyHours).toBeCloseTo(5.3, 1);
  });

  it('has nothing to average for someone new', async () => {
    const support = await createTestUser({ role: 'SUPPORT' });
    const stats = staffStatsSchema.parse(await statsOf(support, support));
    expect(stats.speed).toEqual({ firstReplyHours: null, resolutionHours: null });
    expect(stats.active.oldestCreatedAt).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Requesters
// ---------------------------------------------------------------------------

describe('requester statistics', () => {
  it('counts their open tickets, how the closed ones ended and how often they reopened', async () => {
    const requester = await createTestUser({ role: 'REQUESTER' });
    const support = await createTestUser({ role: 'SUPPORT' });

    await createTicket(requester); // New.
    const waiting = await createTicket(requester);
    await setStatus(support, waiting.id, 'IN_PROGRESS');
    await setStatus(support, waiting.id, 'WAITING_ON_REQUESTER', { comment: 'Which printer?' });
    const invalid = await createTicket(requester);
    await setStatus(support, invalid.id, 'CLOSED', {
      closeReason: 'INVALID',
      comment: 'Not ours.',
    });
    const solved = await createTicket(requester);
    await setStatus(support, solved.id, 'IN_PROGRESS');
    await resolve(support, solved.id);
    await setStatus(requester, solved.id, 'IN_PROGRESS', { comment: 'Not fixed.' });
    await resolve(support, solved.id);

    const stats = requesterStatsSchema.parse(await statsOf(requester, requester));
    expect(stats.open).toEqual({
      total: 3,
      NEW: 1,
      IN_PROGRESS: 0,
      WAITING_ON_REQUESTER: 1,
      RESOLVED: 1,
    });
    expect(stats.outcomes).toMatchObject({ raised: 4, reopened: 1 });
    expect(stats.outcomes.closed).toMatchObject({ total: 1, invalid: 1 });
  });
});

// ---------------------------------------------------------------------------
// The weekly chart's counting
// ---------------------------------------------------------------------------

describe('countPerWeek', () => {
  it('counts per week from Monday, oldest first, with empty weeks, ignoring older dates', () => {
    // Wednesday 2026-11-04: its week starts on Monday 2026-11-02.
    const now = new Date('2026-11-04T12:00:00Z');
    const weeks = countPerWeek(
      [
        new Date('2026-11-02T00:00:00Z'), // This Monday.
        new Date('2026-11-01T23:59:00Z'), // Last Sunday: the week before.
        new Date('2026-11-01T10:00:00Z'),
        new Date('2026-01-01T10:00:00Z'), // Long ago: not shown.
      ],
      now,
    );
    expect(weeks).toHaveLength(STATS_WEEKS);
    expect(weeks.at(-1)).toEqual({ weekStart: '2026-11-02', count: 1 });
    expect(weeks.at(-2)).toEqual({ weekStart: '2026-10-26', count: 2 });
    expect(weeks[0]!.weekStart).toBe('2026-08-17');
    expect(weeks.reduce((sum, week) => sum + week.count, 0)).toBe(3);
  });
});
