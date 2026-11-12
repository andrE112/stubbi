import { afterEach, describe, expect, it, vi } from 'vitest';
import { listenForUpdates, parseEvent, readEvents } from './liveUpdates.ts';
import type { LiveEvent } from './liveUpdates.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A response body that delivers these pieces of text one after the other, then ends. */
function streamOf(...pieces: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const piece of pieces) controller.enqueue(encoder.encode(piece));
      controller.close();
    },
  });
}

function streamResponse(...pieces: string[]): Response {
  return new Response(streamOf(...pieces), {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function errorResponse(status: number, code: string): Response {
  return Response.json({ error: { code, message: 'No.' } }, { status });
}

describe('parseEvent', () => {
  it('reads the two events the server sends', () => {
    expect(parseEvent('event: ticket.changed\ndata: {"ticketId":42}')).toEqual({
      type: 'ticket.changed',
      ticketId: 42,
    });
    expect(parseEvent('event: notification\ndata: {"ticketId":7}')).toEqual({
      type: 'notification',
      ticketId: 7,
    });
  });

  it('ignores comments, unknown events and broken data', () => {
    expect(parseEvent(': keep-alive')).toBeNull();
    expect(parseEvent('event: something.else\ndata: {"ticketId":1}')).toBeNull();
    expect(parseEvent('event: ticket.changed\ndata: not json')).toBeNull();
    expect(parseEvent('event: ticket.changed\ndata: {"ticketId":"42"}')).toBeNull();
    expect(parseEvent('')).toBeNull();
  });
});

describe('readEvents', () => {
  it('finds the events however the text is cut into pieces', async () => {
    const events: LiveEvent[] = [];
    await readEvents(
      streamOf(
        ': connected\n\nevent: ticket.ch',
        'anged\ndata: {"ticketId":42}\n',
        '\n: keep-alive\n\nevent: notification\ndata: {"ticketId":42}\n\n',
      ),
      (event) => events.push(event),
    );

    expect(events).toEqual([
      { type: 'ticket.changed', ticketId: 42 },
      { type: 'notification', ticketId: 42 },
    ]);
  });

  it('does not report an event that was cut off when the stream ended', async () => {
    const events: LiveEvent[] = [];
    await readEvents(streamOf('event: ticket.changed\ndata: {"ticketId":42}'), (event) =>
      events.push(event),
    );
    expect(events).toEqual([]);
  });
});

describe('listenForUpdates', () => {
  it('asks for the stream as an event stream', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(() => {
      controller.abort();
      return Promise.resolve(streamResponse());
    });
    vi.stubGlobal('fetch', fetchMock);

    await listenForUpdates({ onEvent: vi.fn(), onReconnect: vi.fn() }, controller.signal, 1);

    const [input, init] = fetchMock.mock.calls[0]!;
    expect(input).toBe('/api/notifications/stream');
    expect(new Headers(init?.headers).get('Accept')).toBe('text/event-stream');
  });

  it('connects again when the stream ends, and says so from the second time on', async () => {
    const controller = new AbortController();
    const onEvent = vi.fn();
    const onReconnect = vi.fn();
    let connections = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        connections += 1;
        // The third connection is the last one the test lets through.
        if (connections === 3) controller.abort();
        return Promise.resolve(
          streamResponse(`event: ticket.changed\ndata: {"ticketId":${connections}}\n\n`),
        );
      }),
    );

    await listenForUpdates({ onEvent, onReconnect }, controller.signal, 1);

    expect(connections).toBe(3);
    expect(onEvent.mock.calls.map(([event]) => (event as LiveEvent).ticketId)).toEqual([1, 2, 3]);
    // Not for the first connection: nothing was missed before it.
    expect(onReconnect).toHaveBeenCalledTimes(2);
  });

  it('keeps trying while the server can not be reached', async () => {
    const controller = new AbortController();
    const onEvent = vi.fn();
    let attempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        attempts += 1;
        if (attempts < 3) return Promise.reject(new TypeError('Failed to fetch'));
        controller.abort();
        return Promise.resolve(streamResponse('event: notification\ndata: {"ticketId":5}\n\n'));
      }),
    );

    await listenForUpdates({ onEvent, onReconnect: vi.fn() }, controller.signal, 1);

    expect(attempts).toBe(3);
    expect(onEvent).toHaveBeenCalledWith({ type: 'notification', ticketId: 5 });
  });

  it('gives up when the login is over', async () => {
    // The stream answers 401, and so does the attempt to refresh the access token.
    const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(errorResponse(401, 'UNAUTHENTICATED')),
    );
    vi.stubGlobal('fetch', fetchMock);

    await listenForUpdates(
      { onEvent: vi.fn(), onReconnect: vi.fn() },
      new AbortController().signal,
      1,
    );

    const paths = fetchMock.mock.calls.map(([input]) => input);
    expect(paths).toEqual(['/api/notifications/stream', '/api/auth/refresh']);
  });

  it('gives up while a temporary password still has to be replaced', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(errorResponse(403, 'PASSWORD_CHANGE_REQUIRED')));
    vi.stubGlobal('fetch', fetchMock);

    await listenForUpdates(
      { onEvent: vi.fn(), onReconnect: vi.fn() },
      new AbortController().signal,
      1,
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
