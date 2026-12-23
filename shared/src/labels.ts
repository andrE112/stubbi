import type { CloseReason, Role, TicketPriority, TicketStatus } from './enums.ts';

// How ticket values are written for people. The stored values (IN_PROGRESS, URGENT, ...)
// are meant for the code. The words live here, in shared/, because the API writes some of
// them too (the CSV export, the audit log's notes).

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

export const ROLE_LABELS: Record<Role, string> = {
  REQUESTER: 'Requester',
  SUPPORT: 'Support',
  ADMIN: 'Admin',
};
