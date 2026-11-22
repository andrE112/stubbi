// Who may do what with a ticket (docs/vision-and-features.md §8 permissions matrix).
//
// Pure functions: they only look at the ticket and the person, never at the database,
// so every rule can be tested with a simple table. The service calls them before it
// changes anything, and `ticketActions` tells the page which buttons to show.
import { RATING_WINDOW_DAYS } from '@stubbi/shared';
import type { CloseReason, TicketActions } from '@stubbi/shared';
import { allowedTransitions, isStaff } from './ticket-status.ts';
import type { Actor, TicketForRules } from './ticket-status.ts';

/**
 * Requesters see only their own tickets; Support and Admin see all.
 * Someone who may not see a ticket gets 404, as if it didn't exist.
 */
export function canView(ticket: TicketForRules, actor: Actor): boolean {
  return isStaff(actor.role) || ticket.requesterId === actor.userId;
}

/** Title and description: Support and Admin until the ticket is closed; the requester only while it is still new. */
export function canEditText(ticket: TicketForRules, actor: Actor): boolean {
  if (ticket.status === 'CLOSED') return false;
  if (isStaff(actor.role)) return true;
  return ticket.requesterId === actor.userId && ticket.status === 'NEW';
}

/** Priority and category are Support's call once a ticket exists. */
export function canEditPriorityAndCategory(ticket: TicketForRules, actor: Actor): boolean {
  return isStaff(actor.role) && ticket.status !== 'CLOSED';
}

/** Support and Admin assign and reassign open tickets. */
export function canAssign(ticket: TicketForRules, actor: Actor): boolean {
  return isStaff(actor.role) && ticket.status !== 'CLOSED';
}

/**
 * May the ticket be left without any assignee? Only while it is NEW: once someone has
 * started working on it, at least one person stays responsible (several are allowed).
 */
export function canHaveNoAssignee(ticket: TicketForRules): boolean {
  return ticket.status === 'NEW';
}

/** Only an admin may delete a ticket, e.g. spam or a test. */
export function canDelete(actor: Actor): boolean {
  return actor.role === 'ADMIN';
}

/**
 * A public comment: Support and Admin until the ticket is closed. The requester while
 * it is open, except when it is Resolved: then they confirm or reopen it (with a
 * comment), so a status change is always a deliberate choice.
 */
export function canComment(ticket: TicketForRules, actor: Actor): boolean {
  if (ticket.status === 'CLOSED') return false;
  if (isStaff(actor.role)) return true;
  return ticket.requesterId === actor.userId && ticket.status !== 'RESOLVED';
}

/** Internal notes are for Support and Admin only, until the ticket is closed. */
export function canAddInternalNote(ticket: TicketForRules, actor: Actor): boolean {
  return isStaff(actor.role) && ticket.status !== 'CLOSED';
}

/** Internal notes, and the files on them, are only ever shown to Support and Admin. */
export function canSeeInternal(actor: Actor): boolean {
  return isStaff(actor.role);
}

/** Files on the ticket itself belong to its description, so the same people may add them. */
export function canAttachToTicket(ticket: TicketForRules, actor: Actor): boolean {
  return canEditText(ticket, actor);
}

/** The parts of a ticket the rating rule looks at, besides its status and requester. */
export type TicketForRating = TicketForRules & {
  closeReason: CloseReason | null;
  closedAt: Date | null;
  ratedAt: Date | null;
};

/** What the ticket page's buttons look at: the rating's fields and who is assigned. */
export type TicketForActions = TicketForRating & { assignees: unknown[] };

/**
 * "Take it" (F-24): Support and Admin take an open ticket no person is assigned to yet,
 * typically one waiting in a team's queue.
 */
export function canTake(ticket: TicketForActions, actor: Actor): boolean {
  return canAssign(ticket, actor) && ticket.assignees.length === 0;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The requester rates the solution once (F-23): while the ticket is Resolved, or once it
 * is closed as solved (confirmed, or closed automatically), for RATING_WINDOW_DAYS after
 * closing. A ticket closed as a duplicate, invalid or cancelled had no solution to rate.
 */
export function canRate(ticket: TicketForRating, actor: Actor, now: Date): boolean {
  // Support and Admin never rate, not even a ticket they opened for themselves: their
  // own stars would count towards their own satisfaction score.
  if (isStaff(actor.role)) return false;
  if (ticket.requesterId !== actor.userId || ticket.ratedAt !== null) return false;
  if (ticket.status === 'RESOLVED') return true;
  return (
    ticket.status === 'CLOSED' &&
    ticket.closeReason === null &&
    ticket.closedAt !== null &&
    now.getTime() - ticket.closedAt.getTime() <= RATING_WINDOW_DAYS * DAY_MS
  );
}

/** Everything this person may do with this ticket, for the ticket page. */
export function ticketActions(
  ticket: TicketForActions,
  actor: Actor,
  now = new Date(),
): TicketActions {
  return {
    canEditText: canEditText(ticket, actor),
    canEditPriorityAndCategory: canEditPriorityAndCategory(ticket, actor),
    canAssign: canAssign(ticket, actor),
    canDelete: canDelete(actor),
    canComment: canComment(ticket, actor),
    canAddInternalNote: canAddInternalNote(ticket, actor),
    canAttachToTicket: canAttachToTicket(ticket, actor),
    canRate: canRate(ticket, actor, now),
    canTake: canTake(ticket, actor),
    transitions: allowedTransitions(ticket, actor),
  };
}
