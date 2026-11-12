// Integration tests for notifications (F-14, F-15): who is told about what, in the app
// and by email, and the /notifications endpoints. The real app runs on a random port
// against the test database. No email leaves the tests: the mailer is replaced by a
// stand-in that only remembers what it was asked to send.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mentionAddress,
  notificationListSchema,
  notificationPreferencesSchema,
  ticketDetailSchema,
  type MentionTarget,
  type TicketDetail,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { eventsSettled } from '../../lib/events.ts';
import { sendEmail } from '../../lib/mailer.ts';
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

// vi.mock replaces the whole mailer module for this file. vi.fn() is a function that
// records every call, so a test can ask "which emails would have been sent?".
vi.mock('../../lib/mailer.ts', () => ({ sendEmail: vi.fn(() => Promise.resolve()) }));

const app = startTestServer();

afterAll(async () => {
  await app.close();
  await cleanUpTestData();
});

type TestUser = Awaited<ReturnType<typeof createTestUser>>;

let rita: TestUser; // the requester
let otto: TestUser; // another requester, never part of Rita's tickets
let sam: TestUser; // Support
let sue: TestUser; // Support
let gina: TestUser; // Support, only ever on a ticket through her group
let ada: TestUser; // Admin
let groupId: number;
let categoryId: number;

beforeAll(async () => {
  rita = await createTestUser({ role: 'REQUESTER', fullName: 'Rita Requester' });
  otto = await createTestUser({ role: 'REQUESTER', fullName: 'Otto Other' });
  sam = await createTestUser({ role: 'SUPPORT', fullName: 'Sam Support' });
  sue = await createTestUser({ role: 'SUPPORT', fullName: 'Sue Support' });
  gina = await createTestUser({ role: 'SUPPORT', fullName: 'Gina Group' });
  ada = await createTestUser({ role: 'ADMIN', fullName: 'Ada Admin' });
  groupId = (await createTestGroup({ name: `Network ${randomUUID()}`, memberIds: [gina.id] })).id;
  categoryId = (await createTestCategory()).id;
});

beforeEach(async () => {
  // Let the previous test's notifications finish, then forget its emails.
  await eventsSettled();
  vi.mocked(sendEmail).mockClear();
});

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function call(user: TestUser, method: string, path: string, body?: unknown) {
  return app.request(method, path, { token: user.token, body });
}

async function createTicket(by: TestUser = rita, requesterId?: number): Promise<TicketDetail> {
  const response = await call(by, 'POST', '/api/tickets', {
    title: `Printer ${randomUUID().slice(0, 8)}`,
    description: 'It does not print.',
    categoryId,
    requesterId,
  });
  expect(response.status).toBe(201);
  const ticket = ticketDetailSchema.parse(response.body);
  trackTicket(ticket.id);
  return ticket;
}

async function assign(by: TestUser, ticketId: number, assigneeIds: number[], groupIds: number[]) {
  const response = await call(by, 'PUT', `/api/tickets/${ticketId}/assignees`, {
    assigneeIds,
    groupIds,
  });
  expect(response.status).toBe(200);
}

async function comment(by: TestUser, ticketId: number, body: string, isInternal = false) {
  const response = await app.request('POST', `/api/tickets/${ticketId}/comments`, {
    token: by.token,
    form: buildForm({ body, isInternal: String(isInternal) }),
  });
  expect(response.status).toBe(201);
}

async function setStatus(by: TestUser, ticketId: number, body: Record<string, unknown>) {
  const response = await call(by, 'POST', `/api/tickets/${ticketId}/status`, body);
  expect(response.status).toBe(200);
}

/** A mention as the editor writes it, e.g. "[@Sam](mention:7)". */
function mention(target: MentionTarget, name = 'someone'): string {
  return `[@${name}](${mentionAddress(target)})`;
}

/**
 * A ticket of Rita's that Sam and Gina's group work on, with the notifications and emails
 * of setting it up already out of the way.
 */
async function ticketInProgress(): Promise<TicketDetail> {
  const ticket = await createTicket();
  await assign(ada, ticket.id, [sam.id], [groupId]);
  await setStatus(sam, ticket.id, { status: 'IN_PROGRESS' });
  await eventsSettled();
  await prisma.notification.deleteMany({ where: { ticketId: ticket.id } });
  vi.mocked(sendEmail).mockClear();
  return ticket;
}

/** What this person was told about this ticket, oldest first, as "TYPE: sentence". */
async function told(user: TestUser, ticketId: number): Promise<string[]> {
  // The notifications are written after the request has answered: wait for them.
  await eventsSettled();
  const rows = await prisma.notification.findMany({
    where: { userId: user.id, ticketId },
    orderBy: { id: 'asc' },
  });
  return rows.map((row) => `${row.type}: ${row.message}`);
}

/** The subjects of the emails this person would have received, oldest first. */
async function emailed(user: TestUser): Promise<string[]> {
  await eventsSettled();
  return vi
    .mocked(sendEmail)
    .mock.calls.map(([email]) => email)
    .filter((email) => email.to === user.email)
    .map((email) => email.subject);
}

// ---------------------------------------------------------------------------
// A new ticket
// ---------------------------------------------------------------------------

describe('a new ticket', () => {
  it('tells every Support user in the app, and confirms it to the requester by email', async () => {
    const ticket = await createTicket();
    const label = `#${ticket.id} ${ticket.title}`;

    expect(await told(sam, ticket.id)).toEqual([`TICKET_CREATED: Rita Requester created ${label}`]);
    expect(await told(sue, ticket.id)).toHaveLength(1);
    // Admins are not told about every new ticket, and nobody about their own action.
    expect(await told(ada, ticket.id)).toEqual([]);
    expect(await told(rita, ticket.id)).toEqual([]);

    // No email to the whole team; one to the requester that the ticket arrived.
    expect(await emailed(sam)).toEqual([]);
    expect(await emailed(rita)).toEqual([`We received your ticket ${label}`]);
    const email = vi.mocked(sendEmail).mock.calls[0]![0];
    expect(email.text).toContain(`/tickets/${ticket.id}`);
  });

  it('created by Support for someone tells that person, and the other Support users', async () => {
    const ticket = await createTicket(sam, rita.id);
    const label = `#${ticket.id} ${ticket.title}`;

    const forRita = `Sam Support created ${label} for you`;
    expect(await told(rita, ticket.id)).toEqual([`TICKET_CREATED: ${forRita}`]);
    expect(await emailed(rita)).toEqual([forRita]);
    expect(await told(sue, ticket.id)).toEqual([`TICKET_CREATED: Sam Support created ${label}`]);
    expect(await told(sam, ticket.id)).toEqual([]);
  });

  it('skips accounts that are not active', async () => {
    const gone = await createTestUser({ role: 'SUPPORT', isActive: false });
    const ticket = await createTicket();
    expect(await told(gone, ticket.id)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Assigned
// ---------------------------------------------------------------------------

describe('assigning', () => {
  it('tells the people added and the members of an added group, not who did it', async () => {
    const ticket = await createTicket();
    const label = `#${ticket.id} ${ticket.title}`;
    await eventsSettled();
    await prisma.notification.deleteMany({ where: { ticketId: ticket.id } });

    await assign(sam, ticket.id, [sam.id, sue.id], [groupId]);

    const forSue = `Sam Support assigned you to ${label}`;
    expect(await told(sue, ticket.id)).toEqual([`ASSIGNED: ${forSue}`]);
    expect(await emailed(sue)).toEqual([forSue]);
    const [forGina] = await told(gina, ticket.id);
    expect(forGina).toMatch(/^ASSIGNED: Sam Support assigned #\d+ .+ to your group Network /);
    expect(await told(sam, ticket.id)).toEqual([]);
    // Assigning is between Support: the requester is not told.
    expect(await told(rita, ticket.id)).toEqual([]);
  });

  it('tells someone added both ways once, as assigned by name', async () => {
    const ticket = await createTicket();
    await eventsSettled();
    await prisma.notification.deleteMany({ where: { ticketId: ticket.id } });

    await assign(ada, ticket.id, [gina.id], [groupId]);
    expect(await told(gina, ticket.id)).toEqual([
      `ASSIGNED: Ada Admin assigned you to #${ticket.id} ${ticket.title}`,
    ]);
  });

  it('says nothing when people are only taken off', async () => {
    const ticket = await createTicket();
    await assign(ada, ticket.id, [sam.id, sue.id], []);
    await eventsSettled();
    await prisma.notification.deleteMany({ where: { ticketId: ticket.id } });

    await assign(ada, ticket.id, [sam.id], []);
    expect(await told(sam, ticket.id)).toEqual([]);
    expect(await told(sue, ticket.id)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------

describe('comments', () => {
  it('a public reply reaches the requester and everyone assigned, except the author', async () => {
    const ticket = await ticketInProgress();
    const sentence = `Sam Support replied on #${ticket.id} ${ticket.title}`;

    await comment(sam, ticket.id, 'Did you try turning it off and on again?');

    expect(await told(rita, ticket.id)).toEqual([`COMMENT: ${sentence}`]);
    expect(await told(gina, ticket.id)).toEqual([`COMMENT: ${sentence}`]);
    expect(await told(sam, ticket.id)).toEqual([]);
    // Sue and Ada are not on the ticket.
    expect(await told(sue, ticket.id)).toEqual([]);
    expect(await told(ada, ticket.id)).toEqual([]);
    expect(await emailed(rita)).toEqual([sentence]);
    expect(await emailed(gina)).toEqual([sentence]);
  });

  it("a requester's reply reaches everyone assigned, also when it restarts the ticket", async () => {
    const ticket = await ticketInProgress();
    await setStatus(sam, ticket.id, { status: 'WAITING_ON_REQUESTER', comment: 'Which printer?' });
    await eventsSettled();
    await prisma.notification.deleteMany({ where: { ticketId: ticket.id } });

    // Answering a waiting ticket puts it back to "In progress": still one notification.
    await comment(rita, ticket.id, 'The one on the second floor.');

    const sentence = `COMMENT: Rita Requester replied on #${ticket.id} ${ticket.title}`;
    expect(await told(sam, ticket.id)).toEqual([sentence]);
    expect(await told(gina, ticket.id)).toEqual([sentence]);
    expect(await told(rita, ticket.id)).toEqual([]);
  });

  it('an internal note reaches the assigned, never the requester', async () => {
    const ticket = await ticketInProgress();

    await comment(sam, ticket.id, 'Probably the driver again.', true);

    expect(await told(gina, ticket.id)).toEqual([
      `COMMENT: Sam Support wrote an internal note on #${ticket.id} ${ticket.title}`,
    ]);
    expect(await told(rita, ticket.id)).toEqual([]);
    expect(await emailed(rita)).toEqual([]);
  });

  it('tells nothing to someone who may no longer open the ticket', async () => {
    // Dana was Support and is assigned; then an admin made her a requester. She stays on
    // the ticket's list of assignees, but can't open the ticket any more.
    const dana = await createTestUser({ role: 'SUPPORT', fullName: 'Dana Demoted' });
    const ticket = await ticketInProgress();
    await assign(ada, ticket.id, [sam.id, dana.id], [groupId]);
    await eventsSettled();
    await prisma.notification.deleteMany({ where: { ticketId: ticket.id } });
    vi.mocked(sendEmail).mockClear();
    await prisma.user.update({ where: { id: dana.id }, data: { role: 'REQUESTER' } });

    await comment(sam, ticket.id, 'A public reply.');
    await comment(sam, ticket.id, `${mention({ kind: 'all' })} an internal note.`, true);
    await setStatus(sam, ticket.id, { status: 'RESOLVED', comment: 'Done.' });

    expect(await told(dana, ticket.id)).toEqual([]);
    expect(await emailed(dana)).toEqual([]);
    // The others on the ticket still hear everything.
    expect(await told(gina, ticket.id)).toHaveLength(3);
  });

  it('sends no email to someone who switched emails off, but still tells them in the app', async () => {
    const ticket = await ticketInProgress();
    const response = await call(rita, 'PUT', '/api/notifications/preferences', {
      emailNotifications: false,
    });
    expect(response.status).toBe(200);

    await comment(sam, ticket.id, 'Any news?');
    expect(await told(rita, ticket.id)).toHaveLength(1);
    expect(await emailed(rita)).toEqual([]);

    await call(rita, 'PUT', '/api/notifications/preferences', { emailNotifications: true });
  });
});

// ---------------------------------------------------------------------------
// Mentions
// ---------------------------------------------------------------------------

describe('mentions', () => {
  it('a mentioned participant gets the mention instead of the general message', async () => {
    const ticket = await ticketInProgress();
    const label = `#${ticket.id} ${ticket.title}`;

    await comment(sam, ticket.id, `${mention({ kind: 'person', userId: rita.id })} please check.`);

    expect(await told(rita, ticket.id)).toEqual([`MENTION: Sam Support mentioned you on ${label}`]);
    expect(await emailed(rita)).toEqual([`Sam Support mentioned you on ${label}`]);
    // Gina is on the ticket but not mentioned: the general message.
    expect(await told(gina, ticket.id)).toEqual([`COMMENT: Sam Support replied on ${label}`]);
  });

  it('goes by the id in the address: the name in the text means nothing', async () => {
    const ticket = await ticketInProgress();

    // The text says "Sue Support", the address says Rita.
    await comment(sam, ticket.id, mention({ kind: 'person', userId: rita.id }, 'Sue Support'));

    expect((await told(rita, ticket.id))[0]).toMatch(/^MENTION:/);
    expect(await told(sue, ticket.id)).toEqual([]);
  });

  it('ignores a mention of someone who takes no part in the ticket', async () => {
    const ticket = await ticketInProgress();

    await comment(
      sam,
      ticket.id,
      `${mention({ kind: 'person', userId: otto.id })} ${mention({ kind: 'person', userId: sue.id })}`,
    );

    expect(await told(otto, ticket.id)).toEqual([]);
    expect(await told(sue, ticket.id)).toEqual([]);
  });

  it('a group mention reaches its current members, also when the group is not on the ticket', async () => {
    const ticket = await ticketInProgress();
    const others = await createTestGroup({ memberIds: [sue.id, ada.id] });

    await comment(rita, ticket.id, `${mention({ kind: 'group', groupId: others.id })} help!`);

    const sentence = `MENTION: Rita Requester mentioned you on #${ticket.id} ${ticket.title}`;
    expect(await told(sue, ticket.id)).toEqual([sentence]);
    expect(await told(ada, ticket.id)).toEqual([sentence]);
  });

  it('a deactivated group can not be mentioned', async () => {
    const ticket = await ticketInProgress();
    const retired = await createTestGroup({ isActive: false, memberIds: [sue.id] });

    await comment(sam, ticket.id, mention({ kind: 'group', groupId: retired.id }));
    expect(await told(sue, ticket.id)).toEqual([]);
  });

  it('@all means everyone taking part, also someone who only wrote on the ticket', async () => {
    const ticket = await ticketInProgress();
    // Ada is not assigned, but takes part from now on by having written.
    await comment(ada, ticket.id, 'I had a look as well.');
    await eventsSettled();
    await prisma.notification.deleteMany({ where: { ticketId: ticket.id } });

    await comment(sam, ticket.id, `${mention({ kind: 'all' })} this is fixed.`);

    for (const person of [rita, gina, ada]) {
      expect((await told(person, ticket.id))[0]).toMatch(/^MENTION: Sam Support mentioned you on/);
    }
    expect(await told(sam, ticket.id)).toEqual([]);
    expect(await told(sue, ticket.id)).toEqual([]);
  });

  it('@Support means the Support users taking part, not the requester or admins', async () => {
    const ticket = await ticketInProgress();
    await comment(ada, ticket.id, 'I had a look as well.');
    await eventsSettled();
    await prisma.notification.deleteMany({ where: { ticketId: ticket.id } });

    await comment(rita, ticket.id, `${mention({ kind: 'role', role: 'SUPPORT' })} any news?`);

    expect((await told(sam, ticket.id))[0]).toMatch(/^MENTION:/);
    expect((await told(gina, ticket.id))[0]).toMatch(/^MENTION:/);
    // Ada wrote on the ticket but is an admin and not assigned: nothing at all.
    expect(await told(ada, ticket.id)).toEqual([]);
  });

  it('in an internal note nobody who may not read it is told, however they are mentioned', async () => {
    const ticket = await ticketInProgress();

    await comment(
      sam,
      ticket.id,
      `${mention({ kind: 'person', userId: rita.id })} ${mention({ kind: 'all' })} internal!`,
      true,
    );

    expect(await told(rita, ticket.id)).toEqual([]);
    expect(await emailed(rita)).toEqual([]);
    expect(await told(gina, ticket.id)).toEqual([
      `MENTION: Sam Support mentioned you in an internal note on #${ticket.id} ${ticket.title}`,
    ]);
  });
});

// ---------------------------------------------------------------------------
// Status changes
// ---------------------------------------------------------------------------

describe('status changes', () => {
  it('tell the requester and the assigned, each in words that fit them', async () => {
    const ticket = await ticketInProgress();
    const label = `#${ticket.id} ${ticket.title}`;

    await setStatus(sam, ticket.id, { status: 'WAITING_ON_REQUESTER', comment: 'Which printer?' });
    expect(await told(rita, ticket.id)).toEqual([
      `STATUS_CHANGED: Sam Support needs your answer on ${label}`,
    ]);
    expect(await told(gina, ticket.id)).toEqual([
      `STATUS_CHANGED: Sam Support is waiting for the requester on ${label}`,
    ]);
    expect(await told(sam, ticket.id)).toEqual([]);

    await setStatus(sam, ticket.id, { status: 'RESOLVED', comment: 'New toner is in.' });
    expect((await told(rita, ticket.id))[1]).toBe(
      `STATUS_CHANGED: Sam Support resolved ${label}. Please confirm the solution or reopen the ticket`,
    );
    expect((await emailed(rita))[1]).toContain('resolved');

    await setStatus(rita, ticket.id, { status: 'IN_PROGRESS', comment: 'Still broken.' });
    expect((await told(sam, ticket.id))[0]).toBe(
      `STATUS_CHANGED: Rita Requester reopened ${label}`,
    );
    expect((await told(gina, ticket.id))[2]).toBe(
      `STATUS_CHANGED: Rita Requester reopened ${label}`,
    );
  });

  it('starting a new ticket tells the requester, and nobody about assigning oneself', async () => {
    const ticket = await createTicket();
    await eventsSettled();
    await prisma.notification.deleteMany({ where: { ticketId: ticket.id } });

    // Nobody is assigned, so Sam becomes the assignee by starting it.
    await setStatus(sam, ticket.id, { status: 'IN_PROGRESS' });

    expect(await told(rita, ticket.id)).toEqual([
      `STATUS_CHANGED: Sam Support started working on #${ticket.id} ${ticket.title}`,
    ]);
    expect(await told(sam, ticket.id)).toEqual([]);
  });

  it('a mention in the note of a status change is told as a mention', async () => {
    const ticket = await ticketInProgress();

    await setStatus(sam, ticket.id, {
      status: 'RESOLVED',
      comment: `${mention({ kind: 'group', groupId })} thanks for the help.`,
    });

    expect((await told(gina, ticket.id))[0]).toMatch(/^MENTION: Sam Support mentioned you on/);
    expect((await told(rita, ticket.id))[0]).toMatch(/^STATUS_CHANGED: Sam Support resolved/);
  });

  it('the automatic close tells everyone on the ticket, with no person named', async () => {
    const ticket = await ticketInProgress();
    await setStatus(sam, ticket.id, { status: 'RESOLVED', comment: 'Done.' });
    await eventsSettled();
    await prisma.notification.deleteMany({ where: { ticketId: ticket.id } });
    vi.mocked(sendEmail).mockClear();
    // Pretend it was resolved eight days ago.
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: { resolvedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) },
    });

    await closeStaleResolvedTickets();

    const sentence = `#${ticket.id} ${ticket.title} was closed automatically, 7 days after it was resolved`;
    for (const person of [rita, sam, gina]) {
      expect(await told(person, ticket.id)).toEqual([`STATUS_CHANGED: ${sentence}`]);
    }
    expect(await emailed(rita)).toEqual([sentence]);
  });
});

// ---------------------------------------------------------------------------
// The endpoints
// ---------------------------------------------------------------------------

describe('GET /api/notifications', () => {
  it('lists only your own, newest first, with the unread count', async () => {
    const ticket = await ticketInProgress();
    await comment(sam, ticket.id, 'First.');
    await comment(sam, ticket.id, 'Second.');
    await setStatus(sam, ticket.id, { status: 'RESOLVED', comment: 'Done.' });
    await eventsSettled();

    const response = await call(rita, 'GET', '/api/notifications?pageSize=2');
    expect(response.status).toBe(200);
    const list = notificationListSchema.parse(response.body);

    expect(list.items).toHaveLength(2);
    expect(list.items[0]!.type).toBe('STATUS_CHANGED');
    expect(list.items[0]!.ticketId).toBe(ticket.id);
    expect(list.items[0]!.isRead).toBe(false);
    expect(list.items[1]!.type).toBe('COMMENT');
    const mine = await prisma.notification.count({ where: { userId: rita.id } });
    expect(list.total).toBe(mine);
    expect(list.unreadCount).toBe(
      await prisma.notification.count({ where: { userId: rita.id, readAt: null } }),
    );

    // Otto was never told anything.
    const ottos = notificationListSchema.parse(
      (await call(otto, 'GET', '/api/notifications')).body,
    );
    expect(ottos).toMatchObject({ items: [], total: 0, unreadCount: 0 });
  });

  it('needs a login', async () => {
    expectApiError(await app.request('GET', '/api/notifications'), 401, 'UNAUTHENTICATED');
  });

  it('refuses a page size that is too large', async () => {
    expectApiError(
      await call(rita, 'GET', '/api/notifications?pageSize=1000'),
      400,
      'VALIDATION_ERROR',
    );
  });
});

describe('marking as read', () => {
  it('marks one notification, and only your own', async () => {
    const ticket = await ticketInProgress();
    await comment(sam, ticket.id, 'Hello.');
    await eventsSettled();
    const ritas = await prisma.notification.findFirstOrThrow({
      where: { userId: rita.id, ticketId: ticket.id },
    });

    // Gina can't mark Rita's notification: for her it doesn't exist.
    expectApiError(
      await call(gina, 'POST', `/api/notifications/${ritas.id}/read`),
      404,
      'NOT_FOUND',
    );
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: ritas.id } })).readAt).toBe(
      null,
    );

    expect((await call(rita, 'POST', `/api/notifications/${ritas.id}/read`)).status).toBe(204);
    const read = await prisma.notification.findUniqueOrThrow({ where: { id: ritas.id } });
    expect(read.readAt).not.toBeNull();

    // A second time changes nothing.
    expect((await call(rita, 'POST', `/api/notifications/${ritas.id}/read`)).status).toBe(204);
    const again = await prisma.notification.findUniqueOrThrow({ where: { id: ritas.id } });
    expect(again.readAt).toEqual(read.readAt);

    expectApiError(await call(rita, 'POST', '/api/notifications/abc/read'), 404, 'NOT_FOUND');
  });

  it('marks all of yours at once, and nobody else’s', async () => {
    const ticket = await ticketInProgress();
    await comment(sam, ticket.id, 'One.');
    await comment(sam, ticket.id, 'Two.');
    await eventsSettled();

    expect((await call(rita, 'POST', '/api/notifications/read-all')).status).toBe(204);

    expect(await prisma.notification.count({ where: { userId: rita.id, readAt: null } })).toBe(0);
    // Gina got the same two comments and hasn't read them.
    expect(
      await prisma.notification.count({
        where: { userId: gina.id, ticketId: ticket.id, readAt: null },
      }),
    ).toBe(2);
  });
});

describe('notification preferences', () => {
  it('emails are on for a new account, and the switch can be turned off and on', async () => {
    const fresh = await createTestUser();
    const get = () => call(fresh, 'GET', '/api/notifications/preferences');
    expect(notificationPreferencesSchema.parse((await get()).body).emailNotifications).toBe(true);

    const off = await call(fresh, 'PUT', '/api/notifications/preferences', {
      emailNotifications: false,
    });
    expect(off.status).toBe(200);
    expect(notificationPreferencesSchema.parse((await get()).body).emailNotifications).toBe(false);
  });

  it('refuses anything but true or false', async () => {
    expectApiError(
      await call(rita, 'PUT', '/api/notifications/preferences', { emailNotifications: 'no' }),
      400,
      'VALIDATION_ERROR',
    );
    expectApiError(
      await app.request('GET', '/api/notifications/preferences'),
      401,
      'UNAUTHENTICATED',
    );
  });
});
