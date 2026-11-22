// The ticket lifecycle (docs/vision-and-features.md §5) written as data.
//
// Each row of TRANSITIONS is one allowed change: from which statuses, to which status,
// who may make it, and what has to come with it. Everything else is refused. Keeping the
// rules in one table, instead of spread over if-statements, makes them easy to compare
// with the documentation and to test row by row.
import type { CloseReason, Role, TicketStatus, TicketTransitionOption } from '@stubbi/shared';

/** The person doing something with a ticket. */
export type Actor = { userId: number; role: Role };

/** The parts of a ticket the rules look at. */
export type TicketForRules = { status: TicketStatus; requesterId: number };

/** Support and Admin work on tickets; requesters only on their own. */
export function isStaff(role: Role): boolean {
  return role === 'SUPPORT' || role === 'ADMIN';
}

type TransitionRule = {
  from: readonly TicketStatus[];
  to: TicketStatus;
  /** 'staff' = Support or Admin; 'requester' = the person the ticket is for. */
  who: 'staff' | 'requester';
  /** A required comment explains the change to the other side, e.g. what fixed it. */
  comment: 'required' | 'optional';
  /** Only closing without a solution needs a reason (duplicate, invalid, cancelled). */
  closeReason: 'required' | 'not-allowed';
};

export const TRANSITIONS: readonly TransitionRule[] = [
  // Support starts working on a new ticket.
  {
    from: ['NEW'],
    to: 'IN_PROGRESS',
    who: 'staff',
    comment: 'optional',
    closeReason: 'not-allowed',
  },
  // Support needs something from the requester and says what.
  {
    from: ['IN_PROGRESS'],
    to: 'WAITING_ON_REQUESTER',
    who: 'staff',
    comment: 'required',
    closeReason: 'not-allowed',
  },
  // Support picks it up again. (A requester's public reply does this by itself: see
  // replyResumesWork below.)
  {
    from: ['WAITING_ON_REQUESTER'],
    to: 'IN_PROGRESS',
    who: 'staff',
    comment: 'optional',
    closeReason: 'not-allowed',
  },
  // Support solved it and describes the solution.
  {
    from: ['IN_PROGRESS', 'WAITING_ON_REQUESTER'],
    to: 'RESOLVED',
    who: 'staff',
    comment: 'required',
    closeReason: 'not-allowed',
  },
  // The requester says it is not solved after all, and why.
  {
    from: ['RESOLVED'],
    to: 'IN_PROGRESS',
    who: 'requester',
    comment: 'required',
    closeReason: 'not-allowed',
  },
  // The requester confirms the solution. (In Step 6 the system also does this after 7 days.)
  {
    from: ['RESOLVED'],
    to: 'CLOSED',
    who: 'requester',
    comment: 'optional',
    closeReason: 'not-allowed',
  },
  // Support closes a ticket that won't be solved: a duplicate, invalid or cancelled request.
  {
    from: ['NEW', 'IN_PROGRESS', 'WAITING_ON_REQUESTER'],
    to: 'CLOSED',
    who: 'staff',
    comment: 'optional',
    closeReason: 'required',
  },
];

function mayUse(rule: TransitionRule, ticket: TicketForRules, actor: Actor): boolean {
  return rule.who === 'staff' ? isStaff(actor.role) : actor.userId === ticket.requesterId;
}

/** The rule for this change, or undefined when this person may not make it. */
/**
 * A requester's public reply to a ticket that waits on them puts it back to In progress by
 * itself (§5: "Requester (automatically, by commenting)"). "The requester" is the person the
 * ticket is for, whatever their role: a Support user who asked for help themselves answers
 * as the requester too. An internal note never counts: the requester can't write one.
 */
export function replyResumesWork(
  ticket: TicketForRules,
  actor: Actor,
  isInternal: boolean,
): boolean {
  return (
    !isInternal && actor.userId === ticket.requesterId && ticket.status === 'WAITING_ON_REQUESTER'
  );
}

export function findTransition(
  ticket: TicketForRules,
  actor: Actor,
  to: TicketStatus,
): TransitionRule | undefined {
  return TRANSITIONS.find(
    (rule) => rule.to === to && rule.from.includes(ticket.status) && mayUse(rule, ticket, actor),
  );
}

/** Every change this person may make right now, for the buttons on the ticket page. */
export function allowedTransitions(ticket: TicketForRules, actor: Actor): TicketTransitionOption[] {
  return TRANSITIONS.filter(
    (rule) => rule.from.includes(ticket.status) && mayUse(rule, ticket, actor),
  ).map((rule) => ({
    to: rule.to,
    commentRequired: rule.comment === 'required',
    closeReasonRequired: rule.closeReason === 'required',
  }));
}

/**
 * Checks that a status change comes with what its rule asks for. Returns one entry per
 * problem, in the same shape as the API's validation details, or an empty list.
 */
export function transitionInputProblems(
  rule: TransitionRule,
  input: { comment?: string; closeReason?: CloseReason },
): { path: string; message: string }[] {
  const problems: { path: string; message: string }[] = [];

  if (rule.comment === 'required' && !input.comment) {
    problems.push({ path: 'comment', message: 'Explain this change in a comment.' });
  }
  if (rule.closeReason === 'required' && !input.closeReason) {
    problems.push({ path: 'closeReason', message: 'Choose why the ticket is closed.' });
  }
  if (rule.closeReason === 'not-allowed' && input.closeReason) {
    problems.push({
      path: 'closeReason',
      message: 'A close reason only belongs to closing a ticket without a solution.',
    });
  }

  return problems;
}
