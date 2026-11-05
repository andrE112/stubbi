// Integration tests for comments, internal notes and attachments (F-12, F-13) and the
// automatic close of resolved tickets: the real app on a random port against the test
// database. Uploaded files land in a temporary folder (UPLOAD_DIR in vitest.config.ts).
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MAX_ATTACHMENT_BYTES,
  ticketDetailSchema,
  type TicketDetail,
  type TicketStatus,
} from '@stubbi/shared';
import { config } from '../../config.ts';
import { prisma } from '../../db.ts';
import { cleanFileName } from '@stubbi/shared';
import { storedFilePath } from '../../lib/uploads.ts';
import {
  buildForm,
  cleanUpTestData,
  createTestCategory,
  createTestUser,
  expectApiError,
  startTestServer,
  trackTicket,
  type TestResponse,
} from '../../test-helpers.ts';
import { contentDisposition } from '../attachments/attachments.routes.ts';
import { closeStaleResolvedTickets } from './tickets.service.ts';

const app = startTestServer();

afterAll(async () => {
  await app.close();
  await cleanUpTestData();
});

type TestUser = Awaited<ReturnType<typeof createTestUser>>;

let requester: TestUser;
let otherRequester: TestUser;
let support: TestUser;
let admin: TestUser;
let categoryId: number;

beforeAll(async () => {
  requester = await createTestUser({ role: 'REQUESTER', fullName: 'Rita Requester' });
  otherRequester = await createTestUser({ role: 'REQUESTER', fullName: 'Otto Other' });
  support = await createTestUser({ role: 'SUPPORT', fullName: 'Sam Support' });
  admin = await createTestUser({ role: 'ADMIN', fullName: 'Ada Admin' });
  categoryId = (await createTestCategory()).id;
});

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

// The first bytes of real files, followed by a little filler.
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PDF = '%PDF-1.7\nnot a real document, but it starts like one\n';

function call(user: TestUser, method: string, path: string, body?: unknown) {
  return app.request(method, path, { token: user.token, body });
}

function expectTicket(response: TestResponse, status = 200): TicketDetail {
  expect(response.status).toBe(status);
  return ticketDetailSchema.parse(response.body);
}

async function createTicket(user: TestUser = requester): Promise<TicketDetail> {
  const response = await call(user, 'POST', '/api/tickets', {
    title: `Test ticket ${randomUUID().slice(0, 8)}`,
    description: 'Something does not work.',
    categoryId,
  });
  const ticket = expectTicket(response, 201);
  trackTicket(ticket.id);
  return ticket;
}

function setStatus(user: TestUser, id: number, body: Record<string, unknown>) {
  return call(user, 'POST', `/api/tickets/${id}/status`, body);
}

/** Moves a requester's ticket to `status` the way the lifecycle allows. */
async function moveTo(ticketId: number, status: TicketStatus) {
  const steps: Record<string, Record<string, unknown>> = {
    IN_PROGRESS: { status: 'IN_PROGRESS' },
    WAITING_ON_REQUESTER: { status: 'WAITING_ON_REQUESTER', comment: 'Which printer?' },
    RESOLVED: { status: 'RESOLVED', comment: 'Replaced toner.' },
  };
  const path: Record<string, TicketStatus[]> = {
    IN_PROGRESS: ['IN_PROGRESS'],
    WAITING_ON_REQUESTER: ['IN_PROGRESS', 'WAITING_ON_REQUESTER'],
    RESOLVED: ['IN_PROGRESS', 'RESOLVED'],
    CLOSED: ['IN_PROGRESS', 'RESOLVED'],
  };
  for (const step of path[status] ?? []) {
    expect((await setStatus(support, ticketId, steps[step]!)).status).toBe(200);
  }
  if (status === 'CLOSED') {
    expect((await setStatus(requester, ticketId, { status: 'CLOSED' })).status).toBe(200);
  }
}

type FileSpec = [name: string, content: string | Uint8Array];

function comment(
  user: TestUser,
  ticketId: number,
  fields: Record<string, string>,
  files: FileSpec[] = [],
) {
  return app.request('POST', `/api/tickets/${ticketId}/comments`, {
    token: user.token,
    form: buildForm(fields, files),
  });
}

function upload(user: TestUser, ticketId: number, files: FileSpec[]) {
  return app.request('POST', `/api/tickets/${ticketId}/attachments`, {
    token: user.token,
    form: buildForm({}, files),
  });
}

function download(user: TestUser, attachmentId: number) {
  return app.request('GET', `/api/attachments/${attachmentId}/download`, { token: user.token });
}

function storedFileCount() {
  return fs.readdirSync(config.uploadDir).length;
}

// ---------------------------------------------------------------------------

describe('access control', () => {
  it('answers 401 without a token, before reading any upload', async () => {
    for (const path of ['/api/tickets/1/comments', '/api/tickets/1/attachments']) {
      const response = await app.request('POST', path, {
        form: buildForm({ body: 'Hello' }, [['a.txt', 'hello']]),
      });
      expectApiError(response, 401, 'UNAUTHENTICATED');
    }
    expectApiError(await app.request('GET', '/api/attachments/1/download'), 401, 'UNAUTHENTICATED');
  });

  it('hides another requester’s ticket and its files behind 404', async () => {
    const ticket = await createTicket();
    const withFile = expectTicket(await upload(requester, ticket.id, [['a.txt', 'hello']]), 201);
    const fileId = withFile.attachments[0]!.id;

    expectApiError(await comment(otherRequester, ticket.id, { body: 'Hi' }), 404, 'NOT_FOUND');
    expectApiError(await upload(otherRequester, ticket.id, [['b.txt', 'hello']]), 404, 'NOT_FOUND');
    expectApiError(await download(otherRequester, fileId), 404, 'NOT_FOUND');
    expectApiError(await comment(requester, 999_999_999, { body: 'Hi' }), 404, 'NOT_FOUND');
    expectApiError(await download(admin, 999_999_999), 404, 'NOT_FOUND');
    expectApiError(
      await app.request('GET', '/api/attachments/abc/download', { token: admin.token }),
      404,
      'NOT_FOUND',
    );
  });
});

describe('POST /api/tickets/:id/comments', () => {
  it('lets the requester, Support and Admin write public comments', async () => {
    const ticket = await createTicket();

    expectTicket(await comment(requester, ticket.id, { body: 'It still fails.' }), 201);
    expectTicket(await comment(support, ticket.id, { body: 'Looking into it.' }), 201);
    const detail = expectTicket(
      await comment(admin, ticket.id, { body: 'Same here.', isInternal: 'false' }),
      201,
    );

    expect(detail.status).toBe('NEW');
    expect(detail.comments.map((c) => [c.author.fullName, c.body, c.isInternal])).toEqual([
      ['Rita Requester', 'It still fails.', false],
      ['Sam Support', 'Looking into it.', false],
      ['Ada Admin', 'Same here.', false],
    ]);
    // People are only ever {id, fullName}.
    expect(detail.comments[0]!.author).toEqual({ id: requester.id, fullName: 'Rita Requester' });
    expect(detail.actions).toMatchObject({ canComment: true, canAttachToTicket: true });
  });

  it('stores files with the comment, with the type decided by the server', async () => {
    const ticket = await createTicket();
    const detail = expectTicket(
      await comment(requester, ticket.id, { body: 'Screenshots attached.' }, [
        ['screen.PNG', PNG],
        ['notes.txt', 'line one\nline two\n'],
      ]),
      201,
    );

    const files = detail.comments[0]!.attachments;
    expect(files.map((f) => [f.fileName, f.mimeType, f.sizeBytes])).toEqual([
      ['screen.PNG', 'image/png', PNG.length],
      ['notes.txt', 'text/plain', 18],
    ]);
    expect(files[0]!.uploadedBy).toEqual({ id: requester.id, fullName: 'Rita Requester' });
    // Files of a comment are not listed as files of the ticket itself.
    expect(detail.attachments).toEqual([]);
  });

  it('refuses an empty comment and an invalid isInternal value', async () => {
    const ticket = await createTicket();
    const empty = expectApiError(
      await comment(support, ticket.id, { body: '   ' }),
      400,
      'VALIDATION_ERROR',
    );
    expect(empty.details?.[0]?.path).toBe('body');
    const flag = expectApiError(
      await comment(support, ticket.id, { body: 'Hi', isInternal: 'yes' }),
      400,
      'VALIDATION_ERROR',
    );
    expect(flag.details?.[0]?.path).toBe('isInternal');
  });

  it('keeps internal notes and their files away from the requester', async () => {
    const ticket = await createTicket();
    const asSupport = expectTicket(
      await comment(support, ticket.id, { body: 'Probably the driver.', isInternal: 'true' }, [
        ['driver.log', 'error 42'],
      ]),
      201,
    );
    expect(asSupport.comments).toHaveLength(1);
    expect(asSupport.comments[0]).toMatchObject({ isInternal: true, body: 'Probably the driver.' });
    const fileId = asSupport.comments[0]!.attachments[0]!.id;

    const asAdmin = expectTicket(await call(admin, 'GET', `/api/tickets/${ticket.id}`));
    expect(asAdmin.comments).toHaveLength(1);
    expect((await download(admin, fileId)).status).toBe(200);

    const asRequester = expectTicket(await call(requester, 'GET', `/api/tickets/${ticket.id}`));
    expect(asRequester.comments).toEqual([]);
    expect(asRequester.actions.canAddInternalNote).toBe(false);
    expectApiError(await download(requester, fileId), 404, 'NOT_FOUND');
  });

  it('refuses internal notes from requesters with 403', async () => {
    const ticket = await createTicket();
    expectApiError(
      await comment(requester, ticket.id, { body: 'Secret', isInternal: 'true' }),
      403,
      'FORBIDDEN',
    );
    expect(await prisma.comment.count({ where: { ticketId: ticket.id } })).toBe(0);
  });

  it('sends the requester of a resolved ticket to Confirm or Reopen (409)', async () => {
    const ticket = await createTicket();
    await moveTo(ticket.id, 'RESOLVED');

    const detail = expectTicket(await call(requester, 'GET', `/api/tickets/${ticket.id}`));
    expect(detail.actions.canComment).toBe(false);
    expectApiError(await comment(requester, ticket.id, { body: 'Thanks!' }), 409, 'CONFLICT');

    // Support may still add something; the ticket stays resolved.
    const asSupport = expectTicket(await comment(support, ticket.id, { body: 'FYI' }), 201);
    expect(asSupport.status).toBe('RESOLVED');
  });

  it('refuses everything on a closed ticket with 409', async () => {
    const ticket = await createTicket();
    await moveTo(ticket.id, 'CLOSED');

    for (const user of [requester, support, admin]) {
      const error = expectApiError(await comment(user, ticket.id, { body: 'Hi' }), 409, 'CONFLICT');
      expect(error.message).toBe('A closed ticket cannot be changed.');
    }
    expectApiError(
      await comment(support, ticket.id, { body: 'Note', isInternal: 'true' }),
      409,
      'CONFLICT',
    );
    expectApiError(await upload(admin, ticket.id, [['a.txt', 'hello']]), 409, 'CONFLICT');

    const detail = expectTicket(await call(support, 'GET', `/api/tickets/${ticket.id}`));
    expect(detail.actions).toMatchObject({
      canComment: false,
      canAddInternalNote: false,
      canAttachToTicket: false,
    });
  });

  it('puts a waiting ticket back to In progress when the requester answers', async () => {
    const ticket = await createTicket();
    await moveTo(ticket.id, 'WAITING_ON_REQUESTER');

    const detail = expectTicket(
      await comment(requester, ticket.id, { body: 'The one on floor 2.' }),
      201,
    );
    expect(detail.status).toBe('IN_PROGRESS');
    const last = detail.events.at(-1)!;
    expect(last).toMatchObject({
      type: 'STATUS_CHANGED',
      actor: { id: requester.id, fullName: 'Rita Requester' },
      details: { from: 'WAITING_ON_REQUESTER', to: 'IN_PROGRESS', closeReason: null },
      // The answer is a normal comment, not part of the history entry.
      comment: null,
    });
    // "Which printer?" belongs to the status change, so only the answer is in the conversation.
    expect(detail.comments.map((c) => c.body)).toEqual(['The one on floor 2.']);
  });

  it('leaves a waiting ticket waiting when Support comments', async () => {
    const ticket = await createTicket();
    await moveTo(ticket.id, 'WAITING_ON_REQUESTER');
    const before = expectTicket(await call(support, 'GET', `/api/tickets/${ticket.id}`));

    const afterComment = expectTicket(
      await comment(support, ticket.id, { body: 'Any news?' }),
      201,
    );
    const afterNote = expectTicket(
      await comment(admin, ticket.id, { body: 'Chase on Monday.', isInternal: 'true' }),
      201,
    );
    expect(afterComment.status).toBe('WAITING_ON_REQUESTER');
    expect(afterNote.status).toBe('WAITING_ON_REQUESTER');
    expect(afterNote.events).toHaveLength(before.events.length);
  });

  it('also hands the ticket back when the requester is a Support user', async () => {
    // Support asked for help themselves: on this ticket they are the requester.
    const ticket = await createTicket(support);
    await moveTo(ticket.id, 'WAITING_ON_REQUESTER');

    const detail = expectTicket(
      await comment(support, ticket.id, { body: 'It is the laptop dock.' }),
      201,
    );
    expect(detail.status).toBe('IN_PROGRESS');
  });
});

describe('file checks', () => {
  it('refuses a file larger than 10 MB with 413', async () => {
    const ticket = await createTicket();
    const tooBig = new Uint8Array(MAX_ATTACHMENT_BYTES + 1).fill(0x61); // "aaaa..."
    const error = expectApiError(
      await comment(requester, ticket.id, { body: 'Big log' }, [['big.log', tooBig]]),
      413,
      'PAYLOAD_TOO_LARGE',
    );
    expect(error.message).toBe('Each file may be at most 10 MB.');
    expect(await prisma.comment.count({ where: { ticketId: ticket.id } })).toBe(0);
  });

  it('accepts a file of exactly 10 MB', async () => {
    const ticket = await createTicket();
    const justRight = new Uint8Array(MAX_ATTACHMENT_BYTES).fill(0x61);
    const detail = expectTicket(await upload(requester, ticket.id, [['big.log', justRight]]), 201);
    expect(detail.attachments[0]!.sizeBytes).toBe(MAX_ATTACHMENT_BYTES);
  });

  it('refuses more than 5 files, and files in the wrong field', async () => {
    const ticket = await createTicket();
    const six: FileSpec[] = [1, 2, 3, 4, 5, 6].map((n) => [`f${n}.txt`, 'hello']);
    const error = expectApiError(
      await comment(requester, ticket.id, { body: 'Many' }, six),
      400,
      'VALIDATION_ERROR',
    );
    expect(error.details?.[0]?.path).toBe('files');

    const form = buildForm({ body: 'Wrong field' });
    form.append('file', new Blob(['hello']), 'a.txt');
    const wrongField = await app.request('POST', `/api/tickets/${ticket.id}/comments`, {
      token: requester.token,
      form,
    });
    expect(expectApiError(wrongField, 400, 'VALIDATION_ERROR').details?.[0]?.path).toBe('files');
  });

  it('refuses types that are not allowed, renamed files and empty files', async () => {
    const ticket = await createTicket();
    const filesBefore = storedFileCount();

    const cases: [FileSpec, string][] = [
      [['tool.exe', 'MZ...'], '"tool.exe" is not one of the allowed file types.'],
      [['noextension', 'hello'], '"noextension" is not one of the allowed file types.'],
      [['photo.png', 'just some text'], '"photo.png" is not really a .png file.'],
      [['report.pdf', PNG], '"report.pdf" is not really a .pdf file.'],
      [
        ['binary.txt', new Uint8Array([0x68, 0x00, 0x69])],
        '"binary.txt" is not really a .txt file.',
      ],
      [['empty.txt', ''], '"empty.txt" is empty.'],
      [
        ['a'.repeat(201) + '.txt', 'hello'],
        `The name of "${'a'.repeat(40)}…" is too long (at most 200 characters).`,
      ],
    ];
    for (const [file, message] of cases) {
      const error = expectApiError(
        await comment(requester, ticket.id, { body: 'With a file' }, [['ok.txt', 'fine'], file]),
        400,
        'VALIDATION_ERROR',
      );
      // Only the bad file is named; nothing was saved, not even the good one.
      expect(error.details).toEqual([{ path: 'files', message }]);
    }
    expect(await prisma.comment.count({ where: { ticketId: ticket.id } })).toBe(0);
    expect(storedFileCount()).toBe(filesBefore);
  });

  it('accepts each allowed kind of file by its first bytes', async () => {
    const ticket = await createTicket();
    const zip = 'PK\x03\x04rest of a zip file';
    const files: FileSpec[] = [
      ['a.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0])],
      ['b.gif', 'GIF89a...'],
      ['c.webp', 'RIFF\x10\x00\x00\x00WEBPVP8 '],
      ['d.pdf', PDF],
      ['e.docx', zip],
    ];
    const detail = expectTicket(await upload(requester, ticket.id, files), 201);
    expect(detail.attachments.map((f) => f.mimeType)).toEqual([
      'image/jpeg',
      'image/gif',
      'image/webp',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ]);

    const more: FileSpec[] = [
      ['f.zip', 'PK\x05\x06' + '\x00'.repeat(18)],
      ['g.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0])],
      ['h.csv', 'a;b\n1;2\n'],
    ];
    expect((await upload(requester, ticket.id, more)).status).toBe(201);
  });

  it('keeps only the base name of a file and removes control characters', async () => {
    const ticket = await createTicket();
    const detail = expectTicket(
      await upload(requester, ticket.id, [
        ['../../etc/report.txt', 'a'],
        ['C:\\Users\\rita\\notes.txt', 'b'],
        ['  tab\there.txt ', 'c'],
      ]),
      201,
    );
    expect(detail.attachments.map((f) => f.fileName)).toEqual([
      'report.txt',
      'notes.txt',
      'tabhere.txt',
    ]);

    // The stored file has a random name, never the user's one.
    const rows = await prisma.attachment.findMany({ where: { ticketId: ticket.id } });
    for (const row of rows) {
      expect(row.storageKey).toMatch(/^[0-9a-f-]{36}$/);
      expect(fs.existsSync(storedFilePath(row.storageKey))).toBe(true);
    }
  });

  it('cleans names as expected', () => {
    expect(cleanFileName('a/b\\c.txt')).toBe('c.txt');
    expect(cleanFileName('invoice\u202Efdp.zip')).toBe('invoicefdp.zip');
    expect(cleanFileName('folder/')).toBe('');
    expect(cleanFileName('Übersicht 2026.pdf')).toBe('Übersicht 2026.pdf');
  });
});

describe('POST /api/tickets/:id/attachments', () => {
  it('lets the requester add files only while the ticket is new; Support any time before Closed', async () => {
    const ticket = await createTicket();
    const first = expectTicket(await upload(requester, ticket.id, [['a.txt', 'hello']]), 201);
    expect(first.attachments.map((f) => f.fileName)).toEqual(['a.txt']);
    expect(first.attachments[0]!.uploadedBy).toEqual({
      id: requester.id,
      fullName: 'Rita Requester',
    });

    await moveTo(ticket.id, 'IN_PROGRESS');
    const started = expectTicket(await call(requester, 'GET', `/api/tickets/${ticket.id}`));
    expect(started.actions.canAttachToTicket).toBe(false);
    expectApiError(await upload(requester, ticket.id, [['b.txt', 'hello']]), 403, 'FORBIDDEN');

    const bySupport = expectTicket(await upload(support, ticket.id, [['c.txt', 'hello']]), 201);
    expect(bySupport.attachments.map((f) => f.fileName)).toEqual(['a.txt', 'c.txt']);
    // Adding files is not a history entry.
    expect(bySupport.events).toHaveLength(started.events.length);
  });

  it('needs at least one file', async () => {
    const ticket = await createTicket();
    const error = expectApiError(await upload(requester, ticket.id, []), 400, 'VALIDATION_ERROR');
    expect(error.details).toEqual([{ path: 'files', message: 'Choose at least one file.' }]);
  });
});

describe('GET /api/attachments/:id/download', () => {
  it('sends the file back unchanged, as a download, with safe headers', async () => {
    const ticket = await createTicket();
    const detail = expectTicket(
      await upload(requester, ticket.id, [['Übersicht "2026".pdf', PDF]]),
      201,
    );
    const file = detail.attachments[0]!;

    for (const user of [requester, support, admin]) {
      const response = await download(user, file.id);
      expect(response.status).toBe(200);
      expect(Buffer.from(response.body as Uint8Array).toString()).toBe(PDF);
      expect(response.headers.get('content-type')).toBe('application/pdf');
      expect(response.headers.get('content-disposition')).toBe(
        `attachment; filename="_bersicht _2026_.pdf"; filename*=UTF-8''%C3%9Cbersicht%20%222026%22.pdf`,
      );
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    }
  });

  it('answers 404 when the file is missing on disk', async () => {
    const ticket = await createTicket();
    const detail = expectTicket(await upload(requester, ticket.id, [['a.txt', 'hello']]), 201);
    const row = await prisma.attachment.findUniqueOrThrow({
      where: { id: detail.attachments[0]!.id },
    });
    fs.unlinkSync(storedFilePath(row.storageKey));

    expectApiError(await download(requester, row.id), 404, 'NOT_FOUND');
  });

  it('encodes every special character of the name', () => {
    expect(contentDisposition("it's (final)*.txt")).toBe(
      `attachment; filename="it's (final)*.txt"; filename*=UTF-8''it%27s%20%28final%29%2A.txt`,
    );
  });
});

describe('deleting a ticket', () => {
  it('deletes its files from disk too', async () => {
    const ticket = await createTicket();
    await upload(requester, ticket.id, [['a.txt', 'hello']]);
    await comment(support, ticket.id, { body: 'Log', isInternal: 'true' }, [['b.log', 'x']]);
    const keys = (await prisma.attachment.findMany({ where: { ticketId: ticket.id } })).map(
      (row) => row.storageKey,
    );
    expect(keys).toHaveLength(2);

    expect((await call(admin, 'DELETE', `/api/tickets/${ticket.id}`)).status).toBe(204);

    expect(await prisma.attachment.count({ where: { ticketId: ticket.id } })).toBe(0);
    for (const key of keys) expect(fs.existsSync(storedFilePath(key))).toBe(false);
  });
});

describe('automatic close', () => {
  const DAY_MS = 24 * 60 * 60 * 1000;

  async function resolvedTicket(resolvedDaysAgo: number) {
    const ticket = await createTicket();
    await moveTo(ticket.id, 'RESOLVED');
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: { resolvedAt: new Date(Date.now() - resolvedDaysAgo * DAY_MS) },
    });
    return ticket;
  }

  it('closes tickets resolved 7 or more days ago, as the system', async () => {
    const old = await resolvedTicket(8);
    const exactlySevenDays = await resolvedTicket(7);
    const recent = await resolvedTicket(6.9);
    const fresh = await createTicket();
    await moveTo(fresh.id, 'RESOLVED');

    expect(await closeStaleResolvedTickets()).toBeGreaterThanOrEqual(2);

    for (const ticket of [old, exactlySevenDays]) {
      const detail = expectTicket(await call(requester, 'GET', `/api/tickets/${ticket.id}`));
      expect(detail.status).toBe('CLOSED');
      expect(detail.closeReason).toBeNull();
      expect(detail.closedAt).not.toBeNull();
      expect(detail.events.at(-1)).toMatchObject({
        type: 'STATUS_CHANGED',
        actor: null,
        details: { from: 'RESOLVED', to: 'CLOSED', closeReason: null },
        comment: null,
      });
    }
    for (const ticket of [recent, fresh]) {
      const detail = expectTicket(await call(requester, 'GET', `/api/tickets/${ticket.id}`));
      expect(detail.status).toBe('RESOLVED');
    }

    // Running it again changes nothing for these tickets.
    await closeStaleResolvedTickets();
    const again = expectTicket(await call(requester, 'GET', `/api/tickets/${old.id}`));
    expect(
      again.events.filter((e) => e.type === 'STATUS_CHANGED' && e.actor === null),
    ).toHaveLength(1);
  });
});
