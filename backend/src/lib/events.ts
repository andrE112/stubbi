// The in-process event bus (ADR-004 "Side effects ... are triggered by in-process events").
//
// A module that changes something announces it with `publish`; another module that wants
// to react calls `subscribe`. The tickets module says "a comment was written", and the
// notifications module decides who should hear about it. Tickets never imports
// notifications, so the two stay independent.
//
// It is built on Node's own EventEmitter. Events are announced AFTER the change is saved
// (after the database transaction), so a listener never sees something that was undone.
import { EventEmitter } from 'node:events';
import type { TicketStatus } from '@stubbi/shared';
import { logger } from './logger.ts';

/** Every event and what comes with it. Events carry IDs; listeners load what they need. */
export type AppEvents = {
  /** A new ticket. */
  'ticket.created': { ticketId: number; actorId: number };
  /** People or groups were added to a ticket's assignees (removals are not announced). */
  'ticket.assigned': { ticketId: number; actorId: number; userIds: number[]; groupIds: number[] };
  /** A public comment or an internal note was written. */
  'ticket.commented': { ticketId: number; actorId: number; commentId: number };
  /** The status changed. `actorId` is null when the system did it (the automatic close). */
  'ticket.statusChanged': {
    ticketId: number;
    actorId: number | null;
    from: TicketStatus;
    to: TicketStatus;
    /** The note written with the change, if there was one. */
    commentId: number | null;
  };
  /**
   * Anything about a ticket changed, also what nobody is notified about (an edited title,
   * a new file, a deleted ticket). The live stream uses it to tell open pages to reload.
   * `requesterId` comes along because a deleted ticket can't be looked up any more.
   */
  'ticket.changed': { ticketId: number; requesterId: number };
};

type Handler<Name extends keyof AppEvents> = (payload: AppEvents[Name]) => void | Promise<void>;

const emitter = new EventEmitter();
// The handlers that are still running, so `eventsSettled` can wait for them.
const running = new Set<Promise<void>>();

/** Announces an event to everyone who subscribed to it. Returns at once. */
export function publish<Name extends keyof AppEvents>(name: Name, payload: AppEvents[Name]): void {
  emitter.emit(name, payload);
}

/**
 * Runs `handler` every time the event is announced. The handler runs on its own: the
 * request that caused the event doesn't wait for it, and a failure in it is logged, never
 * passed on. A reply that was saved must not look failed because an email didn't go out.
 */
export function subscribe<Name extends keyof AppEvents>(name: Name, handler: Handler<Name>): void {
  emitter.on(name, (payload: AppEvents[Name]) => {
    const run: Promise<void> = Promise.resolve()
      .then(() => handler(payload))
      .catch((err: unknown) => {
        logger.error('event handler failed', {
          event: name,
          message: err instanceof Error ? err.message : String(err),
        });
      })
      .finally(() => running.delete(run));
    running.add(run);
  });
}

/**
 * Resolves once every handler started so far has finished. The tests use it to wait for
 * the notifications of a request before checking them.
 */
export async function eventsSettled(): Promise<void> {
  // A handler may publish another event, so check again until nothing is left.
  while (running.size > 0) {
    await Promise.all(running);
  }
}
