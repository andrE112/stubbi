import { z } from 'zod';
import { auditActionSchema, auditEntityTypeSchema } from './enums.ts';
import type { AuditAction } from './enums.ts';
import { defineSort, sortQueryFields } from './sorting.ts';
import { personSchema } from './tickets.ts';

// The audit log (F-28): what was changed in the system, by whom and when. Admins only, and
// read-only: there is no endpoint that changes or deletes an entry.
//   GET /api/audit-log?action=&q=&from=&to=&sort=&order=&page=&pageSize=

export const AUDIT_SEARCH_MAX_LENGTH = 100;

/** The columns the log may be sorted by (shared/src/sorting.ts). The newest first by default. */
export const AUDIT_SORT = defineSort(['createdAt', 'actor', 'action'], {
  sort: 'createdAt',
  order: 'desc',
});
export type AuditSortField = (typeof AUDIT_SORT.fields)[number];

/** Filters (what was done, who did it, between which days) and the order. */
export const auditLogQuerySchema = z
  .object({
    action: auditActionSchema.optional(),
    /** Part of the name or email of the person who did it. */
    q: z.string().trim().max(AUDIT_SEARCH_MAX_LENGTH, 'The name is too long.').optional(),
    /** Calendar days (YYYY-MM-DD) in UTC; both days are included. */
    from: z.iso.date('Enter a valid first day.').optional(),
    to: z.iso.date('Enter a valid last day.').optional(),
    ...sortQueryFields(AUDIT_SORT),
  })
  // Days written as YYYY-MM-DD sort like text, so they can be compared as text.
  .refine(({ from, to }) => !from || !to || from <= to, {
    path: ['to'],
    message: 'The last day must not be before the first day.',
  });
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;

export const auditLogEntrySchema = z.object({
  id: z.number().int().positive(),
  createdAt: z.string(),
  /** Who did it; null when that account no longer exists. */
  actor: personSchema.nullable(),
  action: auditActionSchema,
  /** What it was done to. `id` is 0 for the default SLA times, which are one setting. */
  subject: z.object({
    type: auditEntityTypeSchema,
    id: z.number().int().nonnegative(),
    /** Its name today, or its title when it was deleted; null when neither is known. */
    name: z.string().nullable(),
  }),
  /** More about the change in words, e.g. "Changed: name, team"; null when there is nothing to add. */
  note: z.string().nullable(),
});
export type AuditLogEntry = z.infer<typeof auditLogEntrySchema>;

/** How each action is written on the page. */
export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  USER_CREATED: 'Account created',
  USER_UPDATED: 'Account changed',
  USER_DEACTIVATED: 'Account deactivated',
  USER_REACTIVATED: 'Account reactivated',
  USER_PASSWORD_RESET: 'Password reset by an admin',
  USER_SESSIONS_ENDED: 'All sessions ended',
  PASSWORD_SET_WITH_LINK: 'Password chosen with an emailed link',
  CATEGORY_CREATED: 'Category created',
  CATEGORY_UPDATED: 'Category changed',
  GROUP_CREATED: 'Group created',
  GROUP_UPDATED: 'Group changed',
  GROUP_MEMBER_ADDED: 'Group member added',
  GROUP_MEMBER_REMOVED: 'Group member removed',
  TICKET_DELETED: 'Ticket deleted',
  SLA_TARGETS_UPDATED: 'SLA times changed',
  ARTICLE_DELETED: 'Help article deleted',
  TWO_FACTOR_ENABLED: 'Two-factor login turned on',
  TWO_FACTOR_DISABLED: 'Two-factor login turned off',
  TWO_FACTOR_RESET: 'Two-factor login reset by an admin',
  RECOVERY_CODES_RENEWED: 'New recovery codes made',
  RECOVERY_CODE_USED: 'Logged in with a recovery code',
};
