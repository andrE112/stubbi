import { z } from 'zod';

// Fixed value lists used by both frontend and backend.
// They must match the enums in backend/prisma/schema.prisma (ADR-005).
// Defined as Zod enums instead of TypeScript `enum`, which Node.js type stripping doesn't support.

/** User roles (ADR-007). */
export const roleSchema = z.enum(['REQUESTER', 'SUPPORT', 'ADMIN']);
export type Role = z.infer<typeof roleSchema>;
export const ROLES = roleSchema.options;

/** Ticket lifecycle statuses (docs/vision-and-features.md §5). */
export const ticketStatusSchema = z.enum([
  'NEW',
  'IN_PROGRESS',
  'WAITING_ON_REQUESTER',
  'RESOLVED',
  'CLOSED',
]);
export type TicketStatus = z.infer<typeof ticketStatusSchema>;
export const TICKET_STATUSES = ticketStatusSchema.options;

/** Ticket priorities, lowest to highest. */
export const ticketPrioritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
export type TicketPriority = z.infer<typeof ticketPrioritySchema>;
export const TICKET_PRIORITIES = ticketPrioritySchema.options;

/** Why Support closed a ticket without resolving it. */
export const closeReasonSchema = z.enum(['DUPLICATE', 'INVALID', 'CANCELLED']);
export type CloseReason = z.infer<typeof closeReasonSchema>;
export const CLOSE_REASONS = closeReasonSchema.options;

/** What a ticket history entry records. */
export const ticketEventTypeSchema = z.enum([
  'CREATED',
  'DETAILS_EDITED',
  'PRIORITY_CHANGED',
  'CATEGORY_CHANGED',
  'ASSIGNED',
  'ASSIGNEES_CHANGED',
  'STATUS_CHANGED',
  'RATED',
]);
export type TicketEventType = z.infer<typeof ticketEventTypeSchema>;

/**
 * Actions written to the audit log when an admin changes something (F-04, F-05), and
 * every change to a group's members, whoever makes it (F-21).
 */
export const auditActionSchema = z.enum([
  'USER_CREATED',
  'USER_UPDATED',
  'USER_DEACTIVATED',
  'USER_REACTIVATED',
  'USER_PASSWORD_RESET',
  'USER_SESSIONS_ENDED',
  'PASSWORD_SET_WITH_LINK',
  'CATEGORY_CREATED',
  'CATEGORY_UPDATED',
  'GROUP_CREATED',
  'GROUP_UPDATED',
  'GROUP_MEMBER_ADDED',
  'GROUP_MEMBER_REMOVED',
  'TICKET_DELETED',
  'SLA_TARGETS_UPDATED',
  'ARTICLE_DELETED',
  'TWO_FACTOR_ENABLED',
  'TWO_FACTOR_DISABLED',
  'TWO_FACTOR_RESET',
  'RECOVERY_CODES_RENEWED',
  'RECOVERY_CODE_USED',
]);
export type AuditAction = z.infer<typeof auditActionSchema>;
export const AUDIT_ACTIONS = auditActionSchema.options;

/** What an audit entry can be about. `SlaTarget` is the default SLA times. */
export const auditEntityTypeSchema = z.enum([
  'User',
  'Category',
  'Group',
  'Ticket',
  'Article',
  'SlaTarget',
]);
export type AuditEntityType = z.infer<typeof auditEntityTypeSchema>;
