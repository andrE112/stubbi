// Who may do what with a ticket (docs/vision-and-features.md §8 permissions matrix).
//
// Pure functions: they only look at the ticket and the person, never at the database,
// so every rule can be tested with a simple table. The service calls them before it
// changes anything, and `ticketActions` tells the page which buttons to show.
import type { TicketActions } from '@stubbi/shared';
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

/** Everything this person may do with this ticket, for the ticket page. */
export function ticketActions(ticket: TicketForRules, actor: Actor): TicketActions {
  return {
    canEditText: canEditText(ticket, actor),
    canEditPriorityAndCategory: canEditPriorityAndCategory(ticket, actor),
    canAssign: canAssign(ticket, actor),
    canDelete: canDelete(actor),
    canComment: canComment(ticket, actor),
    canAddInternalNote: canAddInternalNote(ticket, actor),
    canAttachToTicket: canAttachToTicket(ticket, actor),
    transitions: allowedTransitions(ticket, actor),
  };
}
