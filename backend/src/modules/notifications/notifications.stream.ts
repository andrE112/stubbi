// The live stream: Server-Sent Events on GET /api/notifications/stream (ADR-009).
//
// A normal response is sent once and ends. This one stays open: the server keeps the
// response object and writes a small text "event" on it whenever something changes for
// that person. The browser reads the events as they arrive and loads the affected data
// again through the normal endpoints, so an event only ever says THAT something changed
// (a ticket's ID), never what. The permission checks stay where they always are.
//
// The open streams are kept in this process's memory, which is fine for one backend
// process (ADR-004).
import type { Response } from 'express';
import type { Role } from '@stubbi/shared';
import { isStaff } from '../tickets/ticket-status.ts';

/** One open stream: who it belongs to, the response to write on, and how to end it. */
type Stream = { userId: number; role: Role; res: Response; end: () => void };

const streams = new Set<Stream>();

// A proxy or the browser may drop a connection on which nothing happens for a while, so
// a line is written this often just to keep it alive.
const KEEP_ALIVE_MS = 25_000;

type StreamOwner = { userId: number; role: Role; tokenExpiresAt: Date };

/**
 * Turns the response into an open stream for this person. It ends when the browser goes
 * away, when the server shuts down, or when the access token it was opened with expires:
 * the browser then connects again with a fresh token, so a deactivated account or a
 * changed role takes effect here as fast as on the rest of the API (ADR-006).
 */
export function openStream(owner: StreamOwner, res: Response): void {
  res.writeHead(200, {
    // Tells the browser (and proxies) that events follow, piece by piece.
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // nginx would otherwise collect the response before passing it on.
    'X-Accel-Buffering': 'no',
  });
  // A line starting with ":" is a comment in the event-stream format: it carries nothing,
  // but sending it right away lets the browser know the stream is open.
  res.write(': connected\n\n');

  const keepAlive = setInterval(() => res.write(': keep-alive\n\n'), KEEP_ALIVE_MS);
  const untilExpiry = Math.max(0, owner.tokenExpiresAt.getTime() - Date.now());
  const expiry = setTimeout(() => stream.end(), untilExpiry);

  const stream: Stream = {
    userId: owner.userId,
    role: owner.role,
    res,
    // Forget the stream FIRST, then end the response. Writing to a response that has
    // ended is an error that would stop the whole server, so nothing may reach for this
    // stream any more by the time it ends. Safe to call twice.
    end() {
      clearInterval(keepAlive);
      clearTimeout(expiry);
      streams.delete(stream);
      if (!res.writableEnded) res.end();
    },
  };
  streams.add(stream);

  // 'close' fires when the browser hangs up (and after our own end): tidy up either way.
  res.on('close', () => stream.end());
}

/** One event in the event-stream format: its name, then its data as one line of JSON. */
function write(stream: Stream, event: string, data: unknown): void {
  stream.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/** Sends an event to every open stream of these people (someone may have several tabs). */
export function sendToUsers(userIds: number[], event: string, data: unknown): void {
  for (const stream of streams) {
    if (userIds.includes(stream.userId)) write(stream, event, data);
  }
}

/**
 * Sends an event to every Support and Admin user with the app open, and to this one
 * person whatever their role: exactly the people who may see a ticket of that requester.
 */
export function sendToStaffAnd(userId: number, event: string, data: unknown): void {
  for (const stream of streams) {
    if (isStaff(stream.role) || stream.userId === userId) write(stream, event, data);
  }
}

/** Ends every stream, so the server can shut down (server.ts) and tests can finish. */
export function closeAllStreams(): void {
  for (const stream of streams) stream.end();
}

/**
 * Who has the app open right now (F-27): everyone with at least one open stream. The app
 * keeps a stream open only in a tab that is visible (ADR-009), so this means "online now".
 */
export function onlineUserIds(): Set<number> {
  return new Set([...streams].map((stream) => stream.userId));
}

/** How many streams are open. Only the tests look at this. */
export function openStreamCount(): number {
  return streams.size;
}
