import type {
  CloseReason,
  TicketPriority,
  TicketStatus,
  TicketTransitionOption,
} from '@stubbi/shared';

// How the ticket values are written on screen. The stored values (IN_PROGRESS, URGENT, ...)
// are meant for the code, not for people (same idea as ROLE_LABELS in auth/roles.ts).

export const STATUS_LABELS: Record<TicketStatus, string> = {
  NEW: 'New',
  IN_PROGRESS: 'In progress',
  WAITING_ON_REQUESTER: 'Waiting on requester',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
};

export const PRIORITY_LABELS: Record<TicketPriority, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  URGENT: 'Urgent',
};

export const CLOSE_REASON_LABELS: Record<CloseReason, string> = {
  DUPLICATE: 'Duplicate',
  INVALID: 'Invalid',
  CANCELLED: 'Cancelled',
};

/**
 * The text of the button for a status change. The API only says *which* statuses
 * the person may move to; this turns "from X to Y" into what the button should say.
 * It is a wording choice only: whether the button exists at all comes from the API.
 */
export function transitionLabel(from: TicketStatus, transition: TicketTransitionOption): string {
  switch (transition.to) {
    case 'IN_PROGRESS':
      if (from === 'NEW') return 'Start work';
      if (from === 'RESOLVED') return 'Reopen';
      return 'Resume work';
    case 'WAITING_ON_REQUESTER':
      return 'Ask requester';
    case 'RESOLVED':
      return 'Resolve';
    case 'CLOSED':
      // Closing without a solution needs a reason; the requester just confirms the solution.
      if (transition.closeReasonRequired) return 'Close as…';
      return from === 'RESOLVED' ? 'Confirm solved' : 'Close';
    default:
      return STATUS_LABELS[transition.to];
  }
}
