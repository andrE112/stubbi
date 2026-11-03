// Shared helpers for the integration tests of the admin modules (users, categories):
// start the real app on a random port, create test users with ready-made access tokens,
// and send requests. Only test files import this; the running server never does.
//
// Every user and category a test creates is remembered here, and `cleanUpTestData()`
// deletes them again at the end of the test file, so repeated runs pass.
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { expect } from 'vitest';
import { apiErrorSchema, type ErrorCode, type Role } from '@stubbi/shared';
import { createApp } from './app.ts';
import { prisma } from './db.ts';
import { hashPassword } from './lib/password.ts';
import { createAccessToken } from './lib/tokens.ts';

export const DEFAULT_PASSWORD = 'TestPass123!';
export const REFRESH_COOKIE_NAME = 'stubbi_refresh';

// Hashing is deliberately slow, so the shared test password is hashed only once per file.
const defaultPasswordHash = hashPassword(DEFAULT_PASSWORD);

const createdUserIds: number[] = [];
const createdCategoryIds: number[] = [];
const createdTicketIds: number[] = [];

export type TestResponse = {
  status: number;
  /** The parsed JSON body, or undefined when there is none (e.g. 204). */
  body: unknown;
  headers: Headers;
};

type RequestOptions = {
  /** Sent as `Authorization: Bearer <token>`. */
  token?: string;
  /** Sent as the JSON body. */
  body?: unknown;
  /** Sent as the refresh cookie (`stubbi_refresh=<token>`). */
  refreshToken?: string;
};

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

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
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

  return { request, login, close };
}

type TestUserOptions = {
  role?: Role;
  mustChangePassword?: boolean;
  isActive?: boolean;
  fullName?: string;
  email?: string;
};

/**
 * Inserts a user straight into the database and signs an access token for them.
 * Their password is DEFAULT_PASSWORD.
 */
export async function createTestUser(options: TestUserOptions = {}) {
  const user = await prisma.user.create({
    data: {
      email: options.email ?? `admin-test-${randomUUID()}@stubbi.local`,
      fullName: options.fullName ?? 'Test User',
      passwordHash: defaultPasswordHash,
      role: options.role ?? 'REQUESTER',
      mustChangePassword: options.mustChangePassword ?? false,
      isActive: options.isActive ?? true,
    },
  });
  createdUserIds.push(user.id);

  return {
    id: user.id,
    email: user.email,
    password: DEFAULT_PASSWORD,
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
  await prisma.auditLog.deleteMany({
    where: {
      OR: [
        { entityType: 'User', entityId: { in: createdUserIds } },
        { entityType: 'Category', entityId: { in: createdCategoryIds } },
        { entityType: 'Ticket', entityId: { in: createdTicketIds } },
      ],
    },
  });
  // Tickets first: users and categories can't be deleted while a ticket still points at
  // them (onDelete: Restrict). A ticket's comments and history are deleted with it.
  await prisma.ticket.deleteMany({
    where: {
      OR: [
        { id: { in: createdTicketIds } },
        { requesterId: { in: createdUserIds } },
        { createdById: { in: createdUserIds } },
        { assigneeId: { in: createdUserIds } },
        { categoryId: { in: createdCategoryIds } },
      ],
    },
  });
  // Deleting a user also deletes their refresh tokens (onDelete: Cascade in the schema).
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
