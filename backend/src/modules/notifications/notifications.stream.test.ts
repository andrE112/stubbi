// Integration tests for the live stream (ADR-009): GET /api/notifications/stream keeps
// the response open and writes an event when something changes for the person. The tests
// open real streams with fetch against the app on a random port.
import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ticketDetailSchema } from '@stubbi/shared';
import { config } from '../../config.ts';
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
import { closeAllStreams, openStreamCount, sendToStaffAnd } from './notifications.stream.ts';

const app = startTestServer();

afterAll(async () => {
  closeAllStreams();
  await app.close();
  await cleanUpTestData();
});

type TestUser = Awaited<ReturnType<typeof createTestUser>>;

let rita: TestUser; // the requester
let otto: TestUser; // another requester
let sam: TestUser; // Support, works on Rita's ticket
let sue: TestUser; // Support, not on the ticket
let categoryId: number;

beforeAll(async () => {
  rita = await createTestUser({ role: 'REQUESTER', fullName: 'Rita Requester' });
  otto = await createTestUser({ role: 'REQUESTER', fullName: 'Otto Other' });
  sam = await createTestUser({ role: 'SUPPORT', fullName: 'Sam Support' });
  sue = await createTestUser({ role: 'SUPPORT', fullName: 'Sue Support' });
  categoryId = (await createTestCategory()).id;
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const openStreams: { close: () => void }[] = [];

afterEach(async () => {
  for (const stream of openStreams.splice(0)) stream.close();
  // The server hears about the hang-up a moment later. Wait until it has forgotten every
  // stream, so the next test doesn't count streams that are still going away.
  await vi.waitFor(() => expect(openStreamCount()).toBe(0));
  await eventsSettled();
});

/**
 * Opens the stream as a browser would and collects everything the server writes on it.
 * `text()` is what arrived so far; `ended` resolves when the server ends the stream.
 */
async function openTestStream(token: string) {
  // An AbortController is how a fetch is cancelled: here, to hang up at the end of a test.
  const controller = new AbortController();
  const response = await fetch(`${app.baseUrl}/api/notifications/stream`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: controller.signal,
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('text/event-stream');

  let received = '';
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  const ended = (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        received += value;
      }
    } catch {
      // Hung up by the test itself.
    }
  })();

  const stream = { text: () => received, ended, close: () => controller.abort() };
  openStreams.push(stream);
  // The first thing the server writes: the stream is open and registered.
  await vi.waitFor(() => expect(received).toContain(': connected'));
  return stream;
}

async function createTicket(by: TestUser) {
  const response = await app.request('POST', '/api/tickets', {
    token: by.token,
    body: { title: `Scanner ${randomUUID().slice(0, 8)}`, description: 'It is stuck.', categoryId },
  });
  expect(response.status).toBe(201);
  const ticket = ticketDetailSchema.parse(response.body);
  trackTicket(ticket.id);
  return ticket;
}

async function comment(by: TestUser, ticketId: number, body: string, isInternal = false) {
  const response = await app.request('POST', `/api/tickets/${ticketId}/comments`, {
    token: by.token,
    form: buildForm({ body, isInternal: String(isInternal) }),
  });
  expect(response.status).toBe(201);
}

const changed = (ticketId: number) => `event: ticket.changed\ndata: {"ticketId":${ticketId}}\n\n`;
const notified = (ticketId: number) => `event: notification\ndata: {"ticketId":${ticketId}}\n\n`;

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('GET /api/notifications/stream', () => {
  it('needs a login, and a password that is no longer temporary', async () => {
    expectApiError(await app.request('GET', '/api/notifications/stream'), 401, 'UNAUTHENTICATED');

    const newcomer = await createTestUser({ mustChangePassword: true });
    expectApiError(
      await app.request('GET', '/api/notifications/stream', { token: newcomer.token }),
      403,
      'PASSWORD_CHANGE_REQUIRED',
    );
  });

  it('tells the people who may see a ticket that it changed, and the notified that they were', async () => {
    const ticket = await createTicket(rita);
    await app.request('PUT', `/api/tickets/${ticket.id}/assignees`, {
      token: sam.token,
      body: { assigneeIds: [sam.id], groupIds: [] },
    });
    await eventsSettled();

    const ritas = await openTestStream(rita.token);
    const ottos = await openTestStream(otto.token);
    const sues = await openTestStream(sue.token);

    await comment(sam, ticket.id, 'Have you tried a different cable?');
    await eventsSettled();

    // Rita may see her ticket and was notified about the reply.
    await vi.waitFor(() => {
      expect(ritas.text()).toContain(changed(ticket.id));
      expect(ritas.text()).toContain(notified(ticket.id));
    });
    // Sue is Support: she may see every ticket, but is not on this one, so no notification.
    await vi.waitFor(() => expect(sues.text()).toContain(changed(ticket.id)));
    expect(sues.text()).not.toContain('event: notification');
    // Another requester hears nothing at all about it.
    expect(ottos.text()).toBe(': connected\n\n');
  });

  it('carries only the ticket number, never what was written', async () => {
    const ticket = await createTicket(rita);
    await eventsSettled();
    const ritas = await openTestStream(rita.token);

    await comment(sam, ticket.id, 'A very secret internal remark.', true);
    await eventsSettled();

    // The ticket changed (its "last updated" moved), which is all the stream says.
    await vi.waitFor(() => expect(ritas.text()).toContain(changed(ticket.id)));
    expect(ritas.text()).not.toContain('secret');
    expect(ritas.text()).not.toContain('event: notification');
  });

  it('reaches every open tab of the same person', async () => {
    const first = await openTestStream(rita.token);
    const second = await openTestStream(rita.token);

    const ticket = await createTicket(rita);

    await vi.waitFor(() => {
      expect(first.text()).toContain(changed(ticket.id));
      expect(second.text()).toContain(changed(ticket.id));
    });
  });

  it('forgets a stream when the browser hangs up', async () => {
    const before = openStreamCount();
    const stream = await openTestStream(rita.token);
    expect(openStreamCount()).toBe(before + 1);

    stream.close();
    await vi.waitFor(() => expect(openStreamCount()).toBe(before));
  });

  it('never writes to a stream it has just ended', async () => {
    const stream = await openTestStream(sam.token);

    // The server ends its streams (as on shutdown, or when a token expires) and, in the
    // very same moment, something happens that Support would be told about. Writing to
    // the ended response would be an error that stops the whole server.
    closeAllStreams();
    expect(openStreamCount()).toBe(0);
    sendToStaffAnd(sam.id, 'ticket.changed', { ticketId: 1 });

    await stream.ended;
    expect(stream.text()).toBe(': connected\n\n');
  });

  it('ends the stream when the access token expires', async () => {
    // A token like the app signs them (lib/tokens.ts), but valid for two more seconds only.
    const shortLived = await new SignJWT({
      role: 'REQUESTER',
      mustChangePassword: false,
      mustSetUpTwoFactor: false,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(String(rita.id))
      .setIssuedAt()
      .setIssuer('stubbi')
      .setAudience('stubbi-web')
      .setExpirationTime(Math.floor(Date.now() / 1000) + 2)
      .sign(new TextEncoder().encode(config.jwtSecret));

    const stream = await openTestStream(shortLived);
    const startedAt = Date.now();
    await stream.ended;

    // The server ended it by itself, at about the moment the token ran out.
    expect(Date.now() - startedAt).toBeLessThan(3500);
    // Connecting again with the same token is refused: the browser must refresh it first.
    // (A short pause first, so the token is certainly past its last second.)
    await new Promise((resolve) => setTimeout(resolve, 100));
    const again = await app.request('GET', '/api/notifications/stream', { token: shortLived });
    expectApiError(again, 401, 'UNAUTHENTICATED');
  });
});
