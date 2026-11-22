import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiRequestError,
  apiFetch,
  clearAccessToken,
  getAccessToken,
  setAccessToken,
} from './client.ts';

// A stand-in for a Zod schema: returns what it's given.
const passThrough = { parse: (data: unknown) => data };

// Replaces the browser's fetch with one that returns the given response.
function mockFetch(response: Response) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
}

afterEach(() => {
  vi.unstubAllGlobals();
  // accessToken and the in-flight refresh promise are module-level state in
  // client.ts, so they'd otherwise leak from one test into the next.
  clearAccessToken();
});

describe('apiFetch', () => {
  it('returns the parsed JSON body of a successful response', async () => {
    mockFetch(Response.json({ id: 1042 }));

    await expect(apiFetch('/tickets/1042', passThrough)).resolves.toEqual({ id: 1042 });
  });

  it('turns the API error shape into an ApiRequestError', async () => {
    mockFetch(
      Response.json(
        { error: { code: 'NOT_FOUND', message: 'Ticket not found.' } },
        { status: 404 },
      ),
    );

    const error = await apiFetch('/tickets/1', passThrough).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 404, code: 'NOT_FOUND', message: 'Ticket not found.' });
  });

  it('handles an error response that is not JSON', async () => {
    mockFetch(new Response('<html>Bad Gateway</html>', { status: 502 }));

    const error = await apiFetch('/health', passThrough).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 502, code: 'INTERNAL_ERROR' });
  });

  it('passes undefined to the schema for 204 No Content', async () => {
    mockFetch(new Response(null, { status: 204 }));

    await expect(apiFetch('/tickets/1042', passThrough)).resolves.toBeUndefined();
  });

  it('sends the access token as a Bearer header once one is set', async () => {
    setAccessToken('token-123');
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/tickets/1', passThrough);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer token-123');
  });

  it('sends no Authorization header when no token is set', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/tickets/1', passThrough);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('getAccessToken reflects what was set, and clearAccessToken removes it', () => {
    expect(getAccessToken()).toBeNull();
    setAccessToken('abc');
    expect(getAccessToken()).toBe('abc');
    clearAccessToken();
    expect(getAccessToken()).toBeNull();
  });
});

describe('apiFetch refreshing an expired access token (ADR-006)', () => {
  const user = {
    id: 1,
    email: 'a@example.com',
    fullName: 'A User',
    role: 'REQUESTER',
    mustChangePassword: false,
    twoFactorEnabled: false,
    mustSetUpTwoFactor: false,
  };

  it('a 401 triggers exactly one refresh for several concurrent requests, which then succeed', async () => {
    setAccessToken('expired-token');

    // Every path other than /auth/refresh fails with 401 the first time it's
    // fetched, and succeeds the second time (the retry, after the refresh).
    const attempted = new Set<string>();
    let refreshCalls = 0;

    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/auth/refresh')) {
        refreshCalls += 1;
        return Response.json({ accessToken: 'fresh-token', user });
      }

      if (!attempted.has(url)) {
        attempted.add(url);
        return Response.json(
          { error: { code: 'UNAUTHENTICATED', message: 'Access token expired.' } },
          { status: 401 },
        );
      }

      return Response.json({ ok: true, url });
    });
    vi.stubGlobal('fetch', fetchMock);

    const results = await Promise.all([
      apiFetch('/tickets/1', passThrough),
      apiFetch('/tickets/2', passThrough),
      apiFetch('/tickets/3', passThrough),
    ]);

    expect(refreshCalls).toBe(1);
    expect(results).toEqual([
      { ok: true, url: '/api/tickets/1' },
      { ok: true, url: '/api/tickets/2' },
      { ok: true, url: '/api/tickets/3' },
    ]);
    // The refresh's new token is what the (successful) retries end up using.
    expect(getAccessToken()).toBe('fresh-token');
  });

  it('clears the token and lets the original 401 through when the refresh itself fails', async () => {
    setAccessToken('expired-token');

    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/auth/refresh')) {
        return Response.json(
          { error: { code: 'UNAUTHENTICATED', message: 'Refresh cookie missing or expired.' } },
          { status: 401 },
        );
      }
      return Response.json(
        { error: { code: 'UNAUTHENTICATED', message: 'Access token expired.' } },
        { status: 401 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const error = await apiFetch('/tickets/1', passThrough).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(getAccessToken()).toBeNull();
  });

  it('does not try to refresh on a 401 from /auth/login or /auth/refresh itself', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        Response.json(
          { error: { code: 'UNAUTHENTICATED', message: 'Email or password is incorrect.' } },
          { status: 401 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const error = await apiFetch('/auth/login', passThrough, { method: 'POST' }).catch(
      (e: unknown) => e,
    );

    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    // Just the one call: no attempt to refresh and retry a failed login.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('a session that has ended', () => {
  it('forgets the cached user when the refresh fails', async () => {
    const { getCachedUser, login } = await import('./auth.ts');

    // Log in first, so there is a cached user and an access token.
    mockFetch(
      Response.json({
        accessToken: 'token-1',
        user: {
          id: 1,
          email: 'ada@stubbi.local',
          fullName: 'Ada Admin',
          role: 'ADMIN',
          mustChangePassword: false,
          twoFactorEnabled: false,
          mustSetUpTwoFactor: false,
        },
      }),
    );
    await login({ email: 'ada@stubbi.local', password: 'Stubbi!Demo1' });
    expect(getCachedUser()).not.toBeNull();

    // Now every call fails with 401, including the refresh attempt.
    const unauthorized = () =>
      Response.json(
        { error: { code: 'UNAUTHENTICATED', message: 'Session expired.' } },
        {
          status: 401,
        },
      );
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(unauthorized())),
    );

    await expect(apiFetch('/tickets', passThrough)).rejects.toBeInstanceOf(ApiRequestError);
    expect(getCachedUser()).toBeNull();
  });
});
