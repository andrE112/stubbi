import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, apiFetch } from './client.ts';

// A stand-in for a Zod schema: returns what it's given.
const passThrough = { parse: (data: unknown) => data };

// Replaces the browser's fetch with one that returns the given response.
function mockFetch(response: Response) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
}

afterEach(() => {
  vi.unstubAllGlobals();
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
});
