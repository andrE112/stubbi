// Shared helpers for the integration tests of the admin modules (users, categories):
// start the real app on a random port, create test users with ready-made access tokens,
// and send requests. Only test files import this; the running server never does.
//
// Every user, category, group and ticket a test creates is remembered here, and
// `cleanUpTestData()` deletes them again at the end of the test file, so repeated runs pass.
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { expect } from 'vitest';
import { apiErrorSchema, twoFactorRequiredFor, type ErrorCode, type Role } from '@stubbi/shared';
import { createApp } from './app.ts';
import { prisma } from './db.ts';
import { eventsSettled } from './lib/events.ts';
import { hashPassword } from './lib/password.ts';
import { createAccessToken } from './lib/tokens.ts';
import { encryptSecret } from './lib/secret-box.ts';
import { generateTotpSecret } from './lib/totp.ts';
import { deleteStoredFiles } from './lib/uploads.ts';

export const DEFAULT_PASSWORD = 'TestPass123!';
export const REFRESH_COOKIE_NAME = 'stubbi_refresh';

// Hashing is deliberately slow, so the shared test password is hashed only once per file.
const defaultPasswordHash = hashPassword(DEFAULT_PASSWORD);

const createdUserIds: number[] = [];
const createdCategoryIds: number[] = [];
const createdTicketIds: number[] = [];
const createdGroupIds: number[] = [];

export type TestResponse = {
  status: number;
  /** The parsed JSON body, the raw bytes of a download, or undefined when there is none (e.g. 204). */
  body: unknown;
  headers: Headers;
};

type RequestOptions = {
  /** Sent as `Authorization: Bearer <token>`. */
  token?: string;
  /** Sent as the JSON body. */
  body?: unknown;
  /** Sent as a multipart form instead of JSON (see buildForm). */
  form?: FormData;
  /** Sent as the refresh cookie (`stubbi_refresh=<token>`). */
  refreshToken?: string;
};

/**
 * Sends a multipart form, the way a browser sends a form with files. `files` are
 * [name, content] pairs; text content is sent as UTF-8.
 */
export function buildForm(
  fields: Record<string, string>,
  files: [name: string, content: string | Uint8Array][] = [],
): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  for (const [name, content] of files) form.append('files', new Blob([content]), name);
  return form;
}

/** Starts the app on a random free port. Call `close()` when the tests are done. */
export function startTestServer() {
  const server = createApp().listen(0);
  const baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;

  async function request(
    method: string,
    path: string,
    options: RequestOptions = {},
  ): Promise<TestResponse> {
    const headers: Record<string, string> = {};
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    if (options.refreshToken) headers.Cookie = `${REFRESH_COOKIE_NAME}=${options.refreshToken}`;

    // fetch sets the multipart Content-Type (with its boundary) itself for a FormData body.
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: options.form ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
    });
    // A download is returned as raw bytes; everything else is JSON (or empty).
    const isJson = res.headers.get('content-type')?.startsWith('application/json') ?? false;
    if (!isJson && res.ok) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      return {
        status: res.status,
        body: bytes.length > 0 ? bytes : undefined,
        headers: res.headers,
      };
    }
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined, headers: res.headers };
  }

  /** Logs in through the real endpoint. Returns the response and the refresh token, if any. */
  async function login(email: string, password: string) {
    const response = await request('POST', '/api/auth/login', { body: { email, password } });
    const cookie = response.headers
      .getSetCookie()
      .find((header) => header.startsWith(`${REFRESH_COOKIE_NAME}=`));
    const refreshToken = cookie?.split(';')[0]?.slice(`${REFRESH_COOKIE_NAME}=`.length);
    return { response, refreshToken };
  }

  function close() {
    return new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // baseUrl is for the few tests that need fetch itself (the live stream).
  return { request, login, close, baseUrl };
}

type TestUserOptions = {
  role?: Role;
  mustChangePassword?: boolean;
  isActive?: boolean;
  fullName?: string;
  email?: string;
  /**
   * Two-factor login on (ADR-010). Defaults to on for Support and Admin, who must have it
   * (otherwise every request answers TWO_FACTOR_SETUP_REQUIRED), and off for requesters.
   */
  twoFactor?: boolean;
};

/**
 * Inserts a user straight into the database and signs an access token for them.
 * Their password is DEFAULT_PASSWORD.
 */
export async function createTestUser(options: TestUserOptions = {}) {
  const role = options.role ?? 'REQUESTER';
  const twoFactor = options.twoFactor ?? twoFactorRequiredFor(role);
  // The secret in plain text, so a test can make the codes an app would show.
  const totpSecret = generateTotpSecret();
  const user = await prisma.user.create({
    data: {
      email: options.email ?? `admin-test-${randomUUID()}@stubbi.local`,
      fullName: options.fullName ?? 'Test User',
      passwordHash: defaultPasswordHash,
      role,
      mustChangePassword: options.mustChangePassword ?? false,
      isActive: options.isActive ?? true,
      ...(twoFactor ? { totpSecret: encryptSecret(totpSecret), totpEnabledAt: new Date() } : {}),
    },
  });
  createdUserIds.push(user.id);

  return {
    id: user.id,
    email: user.email,
    password: DEFAULT_PASSWORD,
    totpSecret: twoFactor ? totpSecret : null,
    token: await createAccessToken(user),
  };
}

/** Remember a user created through the API, so the cleanup removes it too. */
export function trackUser(id: number) {
  createdUserIds.push(id);
}

/** Remember a category created through the API, so the cleanup removes it too. */
export function trackCategory(id: number) {
  createdCategoryIds.push(id);
}

/** Remember a ticket created through the API, so the cleanup removes it and its audit entry. */
export function trackTicket(id: number) {
  createdTicketIds.push(id);
}

/** Remember a group created through the API, so the cleanup removes it too. */
export function trackGroup(id: number) {
  createdGroupIds.push(id);
}

/**
 * Inserts a group straight into the database, with the given members. Its name is unique
 * (a random UUID) unless one is given.
 */
export async function createTestGroup(
  options: { isActive?: boolean; name?: string; memberIds?: number[] } = {},
) {
  const group = await prisma.group.create({
    data: {
      name: options.name ?? `Test group ${randomUUID()}`,
      isActive: options.isActive ?? true,
      // A "nested create": the GroupMember rows are written together with the group.
      members: { create: (options.memberIds ?? []).map((userId) => ({ userId })) },
    },
  });
  createdGroupIds.push(group.id);
  return group;
}

/** Inserts a category straight into the database. */
export async function createTestCategory(options: { isActive?: boolean; name?: string } = {}) {
  const category = await prisma.category.create({
    data: { name: options.name ?? `Test ${randomUUID()}`, isActive: options.isActive ?? true },
  });
  createdCategoryIds.push(category.id);
  return category;
}

/** Deletes everything the tests created, including its audit entries. */
export async function cleanUpTestData() {
  // Notifications are written after a request has answered (lib/events.ts). Let the last
  // ones finish first, so none is written for a ticket or user that is already deleted.
  await eventsSettled();
  await prisma.auditLog.deleteMany({
    where: {
      OR: [
        { entityType: 'User', entityId: { in: createdUserIds } },
        { entityType: 'Category', entityId: { in: createdCategoryIds } },
        { entityType: 'Ticket', entityId: { in: createdTicketIds } },
        { entityType: 'Group', entityId: { in: createdGroupIds } },
      ],
    },
  });
  const testTickets = {
    OR: [
      { id: { in: createdTicketIds } },
      { requesterId: { in: createdUserIds } },
      { createdById: { in: createdUserIds } },
      { assignees: { some: { userId: { in: createdUserIds } } } },
      { categoryId: { in: createdCategoryIds } },
      { groups: { some: { groupId: { in: createdGroupIds } } } },
    ],
  };
  // The uploaded files of those tickets, noted before their rows are gone.
  const files = await prisma.attachment.findMany({
    where: { ticket: testTickets },
    select: { storageKey: true },
  });
  // Tickets first: users and categories can't be deleted while a ticket still points at
  // them (onDelete: Restrict). A ticket's comments, history and attachments go with it.
  await prisma.ticket.deleteMany({ where: testTickets });
  await deleteStoredFiles(files.map((file) => file.storageKey));
  // Articles by test users or in test categories (an article keeps its author and category).
  await prisma.article.deleteMany({
    where: {
      OR: [
        { createdById: { in: createdUserIds } },
        { updatedById: { in: createdUserIds } },
        { categoryId: { in: createdCategoryIds } },
      ],
    },
  });
  // A group can't be deleted while a ticket is assigned to it; those tickets are gone now.
  // Its members and join requests go with it (onDelete: Cascade).
  await prisma.group.deleteMany({ where: { id: { in: createdGroupIds } } });
  // Deleting a user also deletes their refresh tokens, group memberships and join requests.
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.category.deleteMany({ where: { id: { in: createdCategoryIds } } });
  await prisma.$disconnect();
}

/** Asserts the status and error code of a response, and returns the error for more checks. */
export function expectApiError(response: TestResponse, status: number, code: ErrorCode) {
  expect(response.status).toBe(status);
  const { error } = apiErrorSchema.parse(response.body);
  expect(error.code).toBe(code);
  return error;
}
