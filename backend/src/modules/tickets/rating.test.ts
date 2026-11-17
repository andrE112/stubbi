// The satisfaction rating (F-23): the requester rates the solution once, with 1 to 5
// stars and an optional comment, on a resolved ticket or one closed as solved (for 14 days).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { summarizeRatings, ticketDetailSchema, userStatsSchema } from '@stubbi/shared';
import type { TicketDetail } from '@stubbi/shared';
import { prisma } from '../../db.ts';
import {
  cleanUpTestData,
  createTestCategory,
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

let sam: TestUser; // Support
let rita: TestUser; // Requester
let otto: TestUser; // another requester
let categoryId: number;

beforeAll(async () => {
  sam = await createTestUser({ role: 'SUPPORT', fullName: 'Sam Support' });
  rita = await createTestUser({ role: 'REQUESTER', fullName: 'Rita Requester' });
  otto = await createTestUser({ role: 'REQUESTER', fullName: 'Otto Other' });
  categoryId = (await createTestCategory({ name: `Rating ${randomUUID()}` })).id;
});

function call(user: TestUser, method: string, path: string, body?: unknown) {
  return app.request(method, path, { token: user.token, body });
}

async function detail(user: TestUser, id: number): Promise<TicketDetail> {
  const response = await call(user, 'GET', `/api/tickets/${id}`);
  expect(response.status).toBe(200);
  return ticketDetailSchema.parse(response.body);
}

/** Rita's new ticket. */
async function newTicket(): Promise<number> {
  const response = await call(rita, 'POST', '/api/tickets', {
    title: 'The printer jams',
    description: 'Every second page.',
    categoryId,
  });
  expect(response.status).toBe(201);
  const id = ticketDetailSchema.parse(response.body).id;
  trackTicket(id);
  return id;
}

/** `by` starts work on Rita's new ticket (and so is assigned to it) and resolves it. */
async function resolvedTicket(by: TestUser = sam): Promise<number> {
  const id = await newTicket();
  expect(
    (await call(by, 'POST', `/api/tickets/${id}/status`, { status: 'IN_PROGRESS' })).status,
  ).toBe(200);
  const resolved = await call(by, 'POST', `/api/tickets/${id}/status`, {
    status: 'RESOLVED',
    comment: 'New drum unit fitted.',
  });
  expect(resolved.status).toBe(200);
  return id;
}

const rate = (user: TestUser, id: number, body: unknown) =>
  call(user, 'POST', `/api/tickets/${id}/rating`, body);

describe('rating a solved ticket', () => {
  it('lets the requester rate a resolved ticket once, with a comment; the team sees it', async () => {
    const id = await resolvedTicket();
    expect((await detail(rita, id)).actions.canRate).toBe(true);
    // Only the requester may rate, never the team.
    expect((await detail(sam, id)).actions.canRate).toBe(false);

    const response = await rate(rita, id, { rating: 4, comment: '  Fast and friendly.  ' });
    expect(response.status).toBe(200);
    const ticket = ticketDetailSchema.parse(response.body);
    expect(ticket.rating).toMatchObject({ rating: 4, comment: 'Fast and friendly.' });
    expect(ticket.actions.canRate).toBe(false);
    // The history says who rated it, and how.
    expect(ticket.events.at(-1)).toMatchObject({
      type: 'RATED',
      details: { rating: 4 },
      actor: { id: rita.id },
    });

    // Once only.
    expectApiError(await rate(rita, id, { rating: 5 }), 409, 'CONFLICT');
    // The team sees it on the ticket.
    expect((await detail(sam, id)).rating).toMatchObject({ rating: 4 });
  });

  it('turns away everyone but the requester', async () => {
    const id = await resolvedTicket();
    expectApiError(await rate(sam, id, { rating: 5 }), 403, 'FORBIDDEN');
    // Another requester may not even know the ticket exists.
    expectApiError(await rate(otto, id, { rating: 5 }), 404, 'NOT_FOUND');
  });

  it('is only for a solved ticket: not before, not after a close without a solution', async () => {
    const open = await newTicket();
    expect((await detail(rita, open)).actions.canRate).toBe(false);
    expectApiError(await rate(rita, open, { rating: 3 }), 409, 'CONFLICT');

    const duplicate = await newTicket();
    const closed = await call(sam, 'POST', `/api/tickets/${duplicate}/status`, {
      status: 'CLOSED',
      closeReason: 'DUPLICATE',
    });
    expect(closed.status).toBe(200);
    expect((await detail(rita, duplicate)).actions.canRate).toBe(false);
    expectApiError(await rate(rita, duplicate, { rating: 1 }), 409, 'CONFLICT');
  });

  it('stays possible for 14 days after a solved ticket is closed', async () => {
    const id = await resolvedTicket();
    // Rita confirms the solution, which closes the ticket.
    expect(
      (await call(rita, 'POST', `/api/tickets/${id}/status`, { status: 'CLOSED' })).status,
    ).toBe(200);
    expect((await detail(rita, id)).actions.canRate).toBe(true);

    // 15 days later it is too late.
    await prisma.ticket.update({
      where: { id },
      data: { closedAt: new Date(Date.now() - 15 * 24 * 60 * 60 * 1000) },
    });
    expect((await detail(rita, id)).actions.canRate).toBe(false);
    expectApiError(await rate(rita, id, { rating: 5 }), 409, 'CONFLICT');

    // 13 days later it still works.
    await prisma.ticket.update({
      where: { id },
      data: { closedAt: new Date(Date.now() - 13 * 24 * 60 * 60 * 1000) },
    });
    expect((await rate(rita, id, { rating: 5 })).status).toBe(200);
  });

  it('takes 1 to 5 whole stars and a comment of at most 1,000 characters', async () => {
    const id = await resolvedTicket();
    for (const body of [
      {},
      { rating: 0 },
      { rating: 6 },
      { rating: 3.5 },
      { rating: '4' },
      { rating: 4, comment: 'x'.repeat(1001) },
    ]) {
      expectApiError(await rate(rita, id, body), 400, 'VALIDATION_ERROR');
    }
    // An empty comment is no comment.
    const response = await rate(rita, id, { rating: 3, comment: '   ' });
    expect(ticketDetailSchema.parse(response.body).rating).toMatchObject({
      rating: 3,
      comment: null,
    });
  });
});

describe('ratings in the profile statistics', () => {
  it('count for everyone who was on the ticket when it was resolved', async () => {
    const kim = await createTestUser({ role: 'SUPPORT', fullName: 'Kim Kind' });
    const first = await resolvedTicket(kim);
    const second = await resolvedTicket(kim);
    await resolvedTicket(kim); // not rated: not counted
    expect((await rate(rita, first, { rating: 2 })).status).toBe(200);
    expect((await rate(rita, second, { rating: 5 })).status).toBe(200);

    const response = await call(kim, 'GET', `/api/users/${kim.id}/stats`);
    const stats = userStatsSchema.parse(response.body);
    if (stats.kind !== 'staff') throw new Error('expected staff statistics');
    expect(stats.satisfaction).toEqual({ count: 2, average: 3.5, byStars: [0, 1, 0, 0, 1] });
  });
});

describe('summarizeRatings', () => {
  it('counts the stars and rounds the average to one decimal', () => {
    expect(summarizeRatings([])).toEqual({ count: 0, average: null, byStars: [0, 0, 0, 0, 0] });
    expect(summarizeRatings([5, 4, 4])).toEqual({
      count: 3,
      average: 4.3,
      byStars: [0, 0, 0, 2, 1],
    });
  });
});
