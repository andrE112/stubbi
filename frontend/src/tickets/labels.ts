import { STATUS_LABELS } from '@stubbi/shared';
import type { TicketStatus, TicketTransitionOption } from '@stubbi/shared';

// How the ticket values are written on screen. The words themselves live in
// shared/src/labels.ts, because the API's CSV export uses them too; they are passed on
// from here so the pages keep importing them from one place.
export { CLOSE_REASON_LABELS, PRIORITY_LABELS, STATUS_LABELS } from '@stubbi/shared';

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
