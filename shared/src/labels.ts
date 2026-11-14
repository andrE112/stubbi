import type { CloseReason, TicketPriority, TicketStatus } from './enums.ts';

// How ticket values are written for people. The stored values (IN_PROGRESS, URGENT, ...)
// are meant for the code. The words live here, in shared/, because the CSV export (written
// by the API) uses the same ones as the screens.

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
