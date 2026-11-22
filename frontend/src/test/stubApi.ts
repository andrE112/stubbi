import { vi } from 'vitest';
import type { PublicUser } from '@stubbi/shared';
import { login, logout } from '../api/auth.ts';

// Helpers for tests of pages that call the API. There is no backend in the tests, so
// `fetch` is replaced by a stub that answers from a table of fake endpoints.

export const adminUser: PublicUser = {
  id: 1,
  email: 'admin@example.com',
  fullName: 'Ada Admin',
  role: 'ADMIN',
  mustChangePassword: false,
  twoFactorEnabled: true,
  mustSetUpTwoFactor: false,
};

export const requesterUser: PublicUser = {
  id: 2,
  email: 'rita@example.com',
  fullName: 'Rita Requester',
  role: 'REQUESTER',
  mustChangePassword: false,
  twoFactorEnabled: false,
  mustSetUpTwoFactor: false,
};

/** What an endpoint handler gets to look at: the address (with its query) and the request. */
export type StubbedRequest = { url: URL; init: RequestInit | undefined };

/** Endpoints by "METHOD /api/path" (no query string), e.g. 'GET /api/users'. */
export type StubbedEndpoints = Record<string, (request: StubbedRequest) => Response>;

/** The JSON body a request was sent with. */
export function bodyOf(init: RequestInit | undefined): unknown {
  return JSON.parse(String(init?.body));
}

/** A JSON error response in the API's error shape (docs/api-conventions.md §4). */
export function apiError(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

/**
 * Replaces `fetch` with a stub that answers from `endpoints`, then logs `user` in, so
 * the page loaders' requireUser() check finds somebody logged in (the login answer
 * comes from the same stub). A call to an endpoint that is not listed fails the test.
 * Returns the stub, to assert which calls were made.
 */
export async function stubApiAs(user: PublicUser, endpoints: StubbedEndpoints) {
  const fetchMock = vi.fn((input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();

    // The login at the start, and the one-time session check the route guards make.
    if (url.pathname === '/api/auth/login' || url.pathname === '/api/auth/refresh') {
      return Promise.resolve(Response.json({ accessToken: 'token-abc', user }));
    }
    if (url.pathname === '/api/auth/logout') {
      return Promise.resolve(new Response(null, { status: 204 }));
    }

    const endpoint = endpoints[`${method} ${url.pathname}`];
    if (!endpoint) {
      throw new Error(`Unexpected fetch: ${method} ${input}`);
    }
    return Promise.resolve(endpoint({ url, init }));
  });
  vi.stubGlobal('fetch', fetchMock);

  await login({ email: user.email, password: 'password-for-the-test' });
  return fetchMock;
}

/** The fetch stub that stubApiAs() returns. */
type FetchStub = Awaited<ReturnType<typeof stubApiAs>>;

/** The calls the page made to one endpoint, e.g. callsTo(fetchStub, 'POST', '/api/users'). */
export function callsTo(fetchStub: FetchStub, method: string, path: string) {
  return fetchStub.mock.calls.filter(([input, init]) => {
    const callMethod = (init?.method ?? 'GET').toUpperCase();
    return callMethod === method && new URL(input, 'http://localhost').pathname === path;
  });
}

/**
 * For afterEach: forgets the logged-in user (the app keeps it in a module variable
 * that would leak into the next test) and puts the real fetch back.
 */
export async function resetApiStub(): Promise<void> {
  await logout().catch(() => {});
  vi.unstubAllGlobals();
}
