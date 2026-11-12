import { ApiRequestError, apiRequest } from './client.ts';

// Live updates (ADR-009): the browser keeps one request to GET /api/notifications/stream
// open, and the server writes a small "event" on it whenever something changes for the
// logged-in person. An event only says THAT something changed; the pages then load their
// data again through the normal endpoints.
//
// The stream is read with fetch instead of the browser's EventSource, because fetch can
// send the access token in the Authorization header like every other request (apiRequest
// adds it, and refreshes it first if it has expired).
//
// The format is "Server-Sent Events": plain text, one event per block, blocks separated
// by an empty line. A line starting with ":" is a comment (the server's keep-alive):
//
//   event: ticket.changed
//   data: {"ticketId":42}
//
//   : keep-alive

/** What the server announces: a ticket the person may see changed, or they were notified. */
export type LiveEvent = { type: 'ticket.changed' | 'notification'; ticketId: number };

const EVENT_TYPES = ['ticket.changed', 'notification'];

/** Reads one block of the stream. Null for comments and for anything not understood. */
export function parseEvent(block: string): LiveEvent | null {
  let type = '';
  let data = '';
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) type = line.slice('event:'.length).trim();
    if (line.startsWith('data:')) data = line.slice('data:'.length).trim();
  }
  if (!EVENT_TYPES.includes(type)) return null;

  try {
    const { ticketId } = JSON.parse(data) as { ticketId?: unknown };
    if (typeof ticketId !== 'number') return null;
    return { type: type as LiveEvent['type'], ticketId };
  } catch {
    return null;
  }
}

/**
 * Reads a stream to its end and calls `onEvent` for every event in it. The text arrives
 * in pieces that can end anywhere, also in the middle of an event, so the pieces are
 * collected until an empty line shows that a block is complete.
 */
export async function readEvents(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: LiveEvent) => void,
): Promise<void> {
  const reader = body.getReader();
  // The stream delivers bytes; the decoder turns them into text. `stream: true` lets a
  // character that was cut in two between pieces be finished by the next piece.
  const decoder = new TextDecoder();
  let pending = '';

  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    pending += decoder.decode(value, { stream: true });

    const blocks = pending.split('\n\n');
    // The last piece is not finished yet (or empty): keep it for the next round.
    pending = blocks.pop() ?? '';
    for (const block of blocks) {
      const event = parseEvent(block);
      if (event) onEvent(event);
    }
  }
}

// How long to wait before connecting again: short at first, then longer while the server
// stays unreachable, so a backend that is down isn't asked several times a second.
const FIRST_RETRY_MS = 1000;
const LONGEST_RETRY_MS = 30_000;

type Listeners = {
  /** Something changed for the person. */
  onEvent: (event: LiveEvent) => void;
  /**
   * The stream is open again after a break. Events during the break were missed, so
   * whoever listens should load its data again once.
   */
  onReconnect: () => void;
};

/**
 * Keeps the stream open until `signal` is aborted (the person logs out or leaves). When
 * the connection ends, it connects again by itself: the server ends every stream when
 * its access token expires, and networks drop connections now and then. It stops for
 * good when the login is over (401) or the app can't be used yet (403).
 *
 * `retryMs` is only for the tests, which don't want to wait a whole second.
 */
export async function listenForUpdates(
  listeners: Listeners,
  signal: AbortSignal,
  retryMs = FIRST_RETRY_MS,
): Promise<void> {
  let wait = retryMs;
  let connectedBefore = false;

  while (!signal.aborted) {
    try {
      const response = await apiRequest('/notifications/stream', {
        headers: { Accept: 'text/event-stream' },
        signal,
      });
      if (connectedBefore) listeners.onReconnect();
      connectedBefore = true;
      wait = retryMs;
      if (response.body) await readEvents(response.body, listeners.onEvent);
    } catch (err) {
      if (signal.aborted) return;
      const status = err instanceof ApiRequestError ? err.status : 0;
      if (status === 401 || status === 403) return;
      // Anything else (the server is restarting, the network is gone): try again, a
      // little later each time.
      wait = Math.min(wait * 2, LONGEST_RETRY_MS);
    }
    await pause(wait, signal);
  }
}

/** Waits `ms` milliseconds, or less if `signal` is aborted meanwhile. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}
