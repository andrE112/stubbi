import { z } from 'zod';
import { closeReasonSchema, ticketPrioritySchema, ticketStatusSchema } from './enums.ts';
import { attachmentSchema } from './attachments.ts';
import { idQuerySchema, idSchema, oneOrMany } from './ids.ts';
import { paginationQuerySchema } from './pagination.ts';
import { ticketSlaSchema } from './sla.ts';
import { defineSort, sortQueryFields } from './sorting.ts';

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

/** The text of a comment or internal note: the same limits as the note on a status change. */
export const commentBodySchema = z
  .string()
  .trim()
  .min(1, 'Write a comment.')
  .max(5_000, 'The comment may be at most 5,000 characters long.')
  .refine((text) => !text.includes('\0'), 'The comment contains characters that are not allowed.');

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

// Satisfaction rating (F-23, docs/vision-and-features.md "Satisfaction rating"): the
// requester rates the solution once, with 1 to 5 stars and an optional comment.

/** How many days after a solved ticket is closed its requester may still rate it. */
export const RATING_WINDOW_DAYS = 14;
export const RATING_COMMENT_MAX_LENGTH = 1000;

/** `POST /api/tickets/:id/rating`. */
export const rateTicketRequestSchema = z.object({
  rating: z
    .number()
    .int('Choose from 1 to 5 stars.')
    .min(1, 'Choose from 1 to 5 stars.')
    .max(5, 'Choose from 1 to 5 stars.'),
  // An empty comment is no comment.
  comment: z
    .string()
    .trim()
    .max(
      RATING_COMMENT_MAX_LENGTH,
      `The comment may be at most ${RATING_COMMENT_MAX_LENGTH} characters long.`,
    )
    .refine((text) => !text.includes('\0'), 'The comment contains characters that are not allowed.')
    .optional()
    .transform((text) => text || undefined),
});
export type RateTicketRequest = z.infer<typeof rateTicketRequestSchema>;

/** A rating as the ticket page shows it. */
export const ticketRatingSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().nullable(),
  ratedAt: z.string(),
});
export type TicketRating = z.infer<typeof ticketRatingSchema>;

/** Several ratings summed up: how many, their average, and how many got 1, 2, … 5 stars. */
export const ratingSummarySchema = z.object({
  count: z.number().int().nonnegative(),
  /** Rounded to one decimal; null without ratings. */
  average: z.number().nullable(),
  /** `byStars[0]` is the number of 1-star ratings, `byStars[4]` of 5-star ones. */
  byStars: z.array(z.number().int().nonnegative()).length(5),
});
export type RatingSummary = z.infer<typeof ratingSummarySchema>;

/** Sums up ratings (each 1 to 5) for the reports and the profile statistics. */
export function summarizeRatings(ratings: number[]): RatingSummary {
  const byStars = [0, 0, 0, 0, 0];
  for (const rating of ratings) byStars[rating - 1]! += 1;
  const average =
    ratings.length === 0
      ? null
      : Math.round((ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length) * 10) / 10;
  return { count: ratings.length, average, byStars };
}

/**
 * Most people one request may assign. Not a rule of the help desk (there is no limit on
 * assignees), only a safety bound, so one request can't carry thousands of ids.
 */
export const MAX_ASSIGNEES = 100;

/**
 * `PUT /api/tickets/:id/assignees`: the complete new lists of Support/Admin users and of
 * groups working on the ticket (several of each are allowed; a group's members count as
 * assignees for as long as they are in it). Both lists empty is only allowed while the
 * ticket is NEW. Both lists are required, so leaving one out never removes everyone in it.
 */
export const setAssigneesRequestSchema = z.object({
  assigneeIds: z
    .array(idSchema)
    .max(MAX_ASSIGNEES, `At most ${MAX_ASSIGNEES} people can be assigned at once.`)
    .refine((ids) => new Set(ids).size === ids.length, 'Each person can be assigned only once.'),
  groupIds: z
    .array(idSchema)
    .max(MAX_ASSIGNEES, `At most ${MAX_ASSIGNEES} groups can be assigned at once.`)
    .refine((ids) => new Set(ids).size === ids.length, 'Each group can be assigned only once.'),
});
export type SetAssigneesRequest = z.infer<typeof setAssigneesRequestSchema>;

/**
 * POST /api/tickets/:id/comments. It is sent as a form (multipart/form-data) because it
 * can carry files, and form fields are always text: `isInternal` arrives as "true" or
 * "false". The files themselves are checked separately (shared/src/attachments.ts).
 */
export const createCommentRequestSchema = z.object({
  body: commentBodySchema,
  /** An internal note is only for Support and Admin. Only they may send "true". */
  isInternal: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});
export type CreateCommentRequest = z.output<typeof createCommentRequestSchema>;

// ---------------------------------------------------------------------------
// The list query: ?status=NEW&status=IN_PROGRESS&assignee=me&sort=priority&page=2
// ---------------------------------------------------------------------------

/** A resolved ticket the requester neither confirms nor reopens is closed after this many days. */
export const AUTO_CLOSE_AFTER_DAYS = 7;

/** The longest search text the ticket list accepts. */
export const TICKET_SEARCH_MAX_LENGTH = 100;

/**
 * The columns a ticket list may be sorted by (shared/src/sorting.ts); anything else is
 * refused with 400. `category` sorts by the category's name, `requester` by the
 * requester's full name, `assignees` by the first name in the Assignees column.
 * Newest first unless asked otherwise.
 */
export const TICKET_SORT = defineSort(
  [
    'id',
    'title',
    'status',
    'priority',
    'category',
    'requester',
    'assignees',
    'createdAt',
    'updatedAt',
    // How well a ticket matches the search text: only with `q`, best first. The ticket
    // list asks for it when something is searched and no column was chosen.
    'relevance',
  ],
  { sort: 'createdAt', order: 'desc' },
);
export type TicketSortField = (typeof TICKET_SORT.fields)[number];

export const ticketListQuerySchema = paginationQuerySchema.extend({
  status: oneOrMany(ticketStatusSchema),
  priority: oneOrMany(ticketPrioritySchema),
  categoryId: oneOrMany(idQuerySchema),
  /**
   * `me` = I am one of the assignees (myself, or as a member of an assigned group),
   * `none` = no person and no group is assigned, a number = that user is one of them,
   * `queue` = my teams' queue (F-24): active tickets assigned to a group I am in that no
   * person has taken yet.
   */
  assignee: z
    .union([z.literal('me'), z.literal('none'), z.literal('queue'), idQuerySchema])
    .optional(),
  /** Calendar days (YYYY-MM-DD); both days are included. */
  createdFrom: z.iso.date().optional(),
  createdTo: z.iso.date().optional(),
  /** Searches the title, or finds a ticket by number ("42" or "#42"). */
  q: z.string().trim().max(TICKET_SEARCH_MAX_LENGTH).optional(),
  /**
   * `true` = only tickets past an SLA deadline (F-18): still open and past the response
   * or the resolution deadline. Support and Admin only; it changes nothing for requesters.
   */
  overdue: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
  ...sortQueryFields(TICKET_SORT),
});
export type TicketListQuery = z.infer<typeof ticketListQuerySchema>;

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

/** A person as shown on a ticket: no email, no role details. */
export const personSchema = z.object({ id: idSchema, fullName: z.string() });
export type Person = z.infer<typeof personSchema>;

const categoryRefSchema = z.object({ id: idSchema, name: z.string() });

/** A group as named in a history entry: its name at the time, copied. */
export const groupRefSchema = z.object({ id: idSchema, name: z.string() });
export type GroupRef = z.infer<typeof groupRefSchema>;

/**
 * A group assigned to a ticket, with the people in it right now (they count as assignees).
 * A deactivated group stays on its tickets until someone removes it.
 */
export const ticketGroupSchema = z.object({
  id: idSchema,
  name: z.string(),
  isActive: z.boolean(),
  /** Sorted by name. */
  members: z.array(personSchema),
});
export type TicketGroup = z.infer<typeof ticketGroupSchema>;

/** One row of a ticket list. */
export const ticketListItemSchema = z.object({
  id: idSchema,
  title: z.string(),
  status: ticketStatusSchema,
  priority: ticketPrioritySchema,
  category: categoryRefSchema,
  requester: personSchema,
  /** The people assigned one by one, in the order they were assigned. */
  assignees: z.array(personSchema),
  /** Whole groups assigned, in the order they were assigned. Both empty = unassigned. */
  groups: z.array(ticketGroupSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** The SLA deadlines and whether they are missed (F-18). Null for requesters. */
  sla: ticketSlaSchema.nullable(),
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
    // Written before tickets could have several assignees; still shown in old histories.
    type: z.literal('ASSIGNED'),
    details: z.object({ from: personSchema.nullable(), to: personSchema.nullable() }),
  }),
  z.object({
    ...eventBase,
    type: z.literal('ASSIGNEES_CHANGED'),
    details: z.object({
      added: z.array(personSchema),
      removed: z.array(personSchema),
      // Entries written before groups existed have no group lists: read them as empty.
      addedGroups: z.array(groupRefSchema).default([]),
      removedGroups: z.array(groupRefSchema).default([]),
    }),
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
  z.object({
    ...eventBase,
    type: z.literal('RATED'),
    details: z.object({ rating: z.number().int().min(1).max(5) }),
  }),
]);
export type TicketEvent = z.infer<typeof ticketEventSchema>;

/**
 * A comment or internal note in the conversation, with its files. (A note written
 * together with a status change is part of that history entry instead.)
 */
export const ticketCommentSchema = z.object({
  id: idSchema,
  author: personSchema,
  body: z.string(),
  /** Only Support and Admin ever receive internal notes. */
  isInternal: z.boolean(),
  createdAt: z.string(),
  attachments: z.array(attachmentSchema),
});
export type TicketComment = z.infer<typeof ticketCommentSchema>;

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
  /** May write a public comment now (requesters: not while Resolved; nobody once Closed). */
  canComment: z.boolean(),
  /** May write an internal note (Support and Admin, until Closed). */
  canAddInternalNote: z.boolean(),
  /** May attach files to the ticket itself (the same people who may edit its description). */
  canAttachToTicket: z.boolean(),
  /** May rate the solution now (the requester, once, on a solved ticket; F-23). */
  canRate: z.boolean(),
  /** May take the ticket from a team's queue: Support and Admin, while no person has (F-24). */
  canTake: z.boolean(),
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
  /** The conversation, oldest first. Internal notes only for Support and Admin. */
  comments: z.array(ticketCommentSchema),
  /** Files attached to the ticket itself (e.g. when it was created), oldest first. */
  attachments: z.array(attachmentSchema),
  /** The requester's rating of the solution, once given (F-23). */
  rating: ticketRatingSchema.nullable(),
  actions: ticketActionsSchema,
});
export type TicketDetail = z.infer<typeof ticketDetailSchema>;
