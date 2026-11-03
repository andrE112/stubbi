import { z } from 'zod';
import { closeReasonSchema, ticketPrioritySchema, ticketStatusSchema } from './enums.ts';
import { paginationQuerySchema } from './pagination.ts';

// Request and response shapes for /api/tickets (F-06 to F-11, docs/api-conventions.md).

// ---------------------------------------------------------------------------
// Text fields
// ---------------------------------------------------------------------------

/** One line, so control characters (tabs, line breaks, the NUL byte) are not allowed. */
export const ticketTitleSchema = z
  .string()
  .trim()
  .min(5, 'The title must be at least 5 characters long.')
  .max(150, 'The title may be at most 150 characters long.')
  .refine((title) => !/\p{Cc}/u.test(title), 'The title contains characters that are not allowed.');

/**
 * Free text, so line breaks are fine. Only the NUL byte is refused: PostgreSQL can't
 * store it, and it would otherwise surface as an unexplained server error.
 */
export const ticketDescriptionSchema = z
  .string()
  .trim()
  .min(1, 'Describe the problem.')
  .max(10_000, 'The description may be at most 10,000 characters long.')
  .refine(
    (text) => !text.includes('\0'),
    'The description contains characters that are not allowed.',
  );

/** The note written together with a status change, e.g. what solved the problem. */
export const statusCommentSchema = z
  .string()
  .trim()
  .min(1, 'Write a short explanation.')
  .max(5_000, 'The comment may be at most 5,000 characters long.')
  .refine((text) => !text.includes('\0'), 'The comment contains characters that are not allowed.');

const idSchema = z.number().int().positive();

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

export const createTicketRequestSchema = z.object({
  title: ticketTitleSchema,
  description: ticketDescriptionSchema,
  categoryId: idSchema,
  /** The requester's suggestion; Support can change it later. */
  priority: ticketPrioritySchema.default('MEDIUM'),
  /** Only Support and Admin may send this, to create a ticket on someone's behalf. */
  requesterId: idSchema.optional(),
});
export type CreateTicketRequest = z.infer<typeof createTicketRequestSchema>;

/** Every field is optional; an empty body is refused, since it would change nothing. */
export const updateTicketRequestSchema = z
  .object({
    title: ticketTitleSchema.optional(),
    description: ticketDescriptionSchema.optional(),
    priority: ticketPrioritySchema.optional(),
    categoryId: idSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: 'Change at least one field.' });
export type UpdateTicketRequest = z.infer<typeof updateTicketRequestSchema>;

/** `POST /api/tickets/:id/status`. Which fields are required depends on the change. */
export const changeStatusRequestSchema = z.object({
  status: ticketStatusSchema,
  comment: statusCommentSchema.optional(),
  closeReason: closeReasonSchema.optional(),
});
export type ChangeStatusRequest = z.infer<typeof changeStatusRequestSchema>;

/** `POST /api/tickets/:id/assignee`. `null` removes the assignee. */
export const assignTicketRequestSchema = z.object({
  assigneeId: idSchema.nullable(),
});
export type AssignTicketRequest = z.infer<typeof assignTicketRequestSchema>;

// ---------------------------------------------------------------------------
// The list query: ?status=NEW&status=IN_PROGRESS&assignee=me&sort=priority&page=2
// ---------------------------------------------------------------------------

/**
 * A query parameter may appear once (`?status=NEW`) or several times
 * (`?status=NEW&status=IN_PROGRESS`, meaning "any of these"). This turns both into a list.
 */
function oneOrMany<T extends z.ZodType>(item: T) {
  return z
    .union([item, z.array(item)])
    .optional()
    .transform((value) =>
      value === undefined ? undefined : Array.isArray(value) ? value : [value],
    );
}

/** The columns a ticket list may be sorted by; anything else is refused with 400. */
export const TICKET_SORT_FIELDS = ['id', 'createdAt', 'updatedAt', 'priority', 'status'] as const;

export const ticketListQuerySchema = paginationQuerySchema.extend({
  status: oneOrMany(ticketStatusSchema),
  priority: oneOrMany(ticketPrioritySchema),
  categoryId: oneOrMany(z.coerce.number().int().positive()),
  /** `me` = assigned to me, `none` = unassigned, a number = assigned to that user. */
  assignee: z
    .union([z.literal('me'), z.literal('none'), z.coerce.number().int().positive()])
    .optional(),
  /** Calendar days (YYYY-MM-DD); both days are included. */
  createdFrom: z.iso.date().optional(),
  createdTo: z.iso.date().optional(),
  /** Searches the title, or finds a ticket by number ("42" or "#42"). */
  q: z.string().trim().max(100).optional(),
  sort: z.enum(TICKET_SORT_FIELDS).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});
export type TicketListQuery = z.infer<typeof ticketListQuerySchema>;

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

/** A person as shown on a ticket: no email, no role details. */
export const personSchema = z.object({ id: idSchema, fullName: z.string() });
export type Person = z.infer<typeof personSchema>;

const categoryRefSchema = z.object({ id: idSchema, name: z.string() });

/** One row of a ticket list. */
export const ticketListItemSchema = z.object({
  id: idSchema,
  title: z.string(),
  status: ticketStatusSchema,
  priority: ticketPrioritySchema,
  category: categoryRefSchema,
  requester: personSchema,
  assignee: personSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TicketListItem = z.infer<typeof ticketListItemSchema>;

// One history entry. `type` says which kind of change it was, and decides the shape of
// `details` (a "discriminated union": Zod picks the right shape by looking at `type`).
const eventBase = {
  id: idSchema,
  createdAt: z.string(),
  /** Null when the system made the change (the automatic close in Step 6). */
  actor: personSchema.nullable(),
  /** The note written together with the change, if there was one. */
  comment: z.string().nullable(),
};

export const ticketEventSchema = z.discriminatedUnion('type', [
  z.object({ ...eventBase, type: z.literal('CREATED'), details: z.null() }),
  z.object({
    ...eventBase,
    type: z.literal('DETAILS_EDITED'),
    details: z.object({ fields: z.array(z.enum(['title', 'description'])) }),
  }),
  z.object({
    ...eventBase,
    type: z.literal('PRIORITY_CHANGED'),
    details: z.object({ from: ticketPrioritySchema, to: ticketPrioritySchema }),
  }),
  z.object({
    ...eventBase,
    type: z.literal('CATEGORY_CHANGED'),
    details: z.object({ from: categoryRefSchema, to: categoryRefSchema }),
  }),
  z.object({
    ...eventBase,
    type: z.literal('ASSIGNED'),
    details: z.object({ from: personSchema.nullable(), to: personSchema.nullable() }),
  }),
  z.object({
    ...eventBase,
    type: z.literal('STATUS_CHANGED'),
    details: z.object({
      from: ticketStatusSchema,
      to: ticketStatusSchema,
      closeReason: closeReasonSchema.nullable(),
    }),
  }),
]);
export type TicketEvent = z.infer<typeof ticketEventSchema>;

/** A status change the current user may make, and what it needs. */
export const ticketTransitionOptionSchema = z.object({
  to: ticketStatusSchema,
  commentRequired: z.boolean(),
  closeReasonRequired: z.boolean(),
});
export type TicketTransitionOption = z.infer<typeof ticketTransitionOptionSchema>;

/**
 * What the current user may do with this ticket. The backend works this out from its
 * rules, so the page only has to show the matching buttons and never repeats the rules.
 */
export const ticketActionsSchema = z.object({
  canEditText: z.boolean(),
  canEditPriorityAndCategory: z.boolean(),
  canAssign: z.boolean(),
  canDelete: z.boolean(),
  transitions: z.array(ticketTransitionOptionSchema),
});
export type TicketActions = z.infer<typeof ticketActionsSchema>;

/** A full ticket, as the detail page shows it. Every change returns this too. */
export const ticketDetailSchema = ticketListItemSchema.extend({
  description: z.string(),
  closeReason: closeReasonSchema.nullable(),
  createdBy: personSchema,
  resolvedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  /** Oldest first. */
  events: z.array(ticketEventSchema),
  actions: ticketActionsSchema,
});
export type TicketDetail = z.infer<typeof ticketDetailSchema>;
