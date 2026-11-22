// Business rules for tickets, their comments and files (F-06 to F-13,
// docs/vision-and-features.md §5 and §8).
//
// The routes only check that someone is logged in. Everything else is decided here, in
// this order for every function that touches an existing ticket:
//   1. load the ticket and check the person may see it (otherwise 404, as if it didn't exist),
//   2. check the rules (policy and lifecycle files) and refuse with 403, 409 or 400,
//   3. write the change together with its history entry in ONE database transaction,
//   4. announce what happened on the event bus (lib/events.ts): the notifications module
//      listens and tells the right people, without this file knowing about it,
//   5. load the ticket again and return it in full.
import {
  ACTIVE_STATUSES,
  AUTO_CLOSE_AFTER_DAYS,
  MAX_ID,
  RATING_WINDOW_DAYS,
  dueDates,
  slaState,
} from '@stubbi/shared';
import type {
  Attachment,
  ChangeStatusRequest,
  GroupRef,
  CreateCommentRequest,
  CreateTicketRequest,
  Page,
  Person,
  RateTicketRequest,
  SetAssigneesRequest,
  TicketComment,
  TicketDetail,
  TicketEvent,
  TicketListItem,
  TicketListQuery,
  TicketSortField,
  UpdateTicketRequest,
} from '@stubbi/shared';
import { prisma } from '../../db.ts';
import { recordAudit } from '../../lib/audit.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.ts';
import { publish } from '../../lib/events.ts';
import { overdueWhere, targetFor } from '../sla/sla.service.ts';
import { searchTickets } from './ticket-search.ts';
import { escapeLikePattern } from '../../lib/search.ts';
import { deleteStoredFiles, storeFiles } from '../../lib/uploads.ts';
import type { CheckedFile, StoredFile } from '../../lib/uploads.ts';
import type { Prisma } from '../../generated/prisma/client.ts';
import { findTransition, isStaff, transitionInputProblems } from './ticket-status.ts';
import type { Actor } from './ticket-status.ts';
import {
  canAddInternalNote,
  canAssign,
  canAttachToTicket,
  canComment,
  canRate,
  canDelete,
  canEditPriorityAndCategory,
  canEditText,
  canHaveNoAssignee,
  canSeeInternal,
  canView,
  ticketActions,
} from './tickets.policy.ts';

// ---------------------------------------------------------------------------
// Reading a ticket from the database and shaping it for the API
// ---------------------------------------------------------------------------

// `include` tells Prisma which related rows to load together with the ticket.
// `select` inside it limits a relation to the listed columns (never an email or hash).
const personFields = { select: { id: true, fullName: true } } as const;

// The assignees in the order they were assigned. People assigned in the same request get
// the same time, so the user id decides between them, and the order never changes.
const assigneesInclude = {
  orderBy: [{ assignedAt: 'asc' }, { userId: 'asc' }],
  select: { user: personFields },
} satisfies Prisma.Ticket$assigneesArgs;

// The groups in the order they were assigned (the group id decides between groups assigned
// together), each with the people in it right now, sorted by name. The link is "live": who
// counts as working on the ticket through a group is read from the group every time.
const groupsInclude = {
  orderBy: [{ assignedAt: 'asc' }, { groupId: 'asc' }],
  select: {
    group: {
      select: {
        id: true,
        name: true,
        isActive: true,
        members: {
          orderBy: [{ user: { fullName: 'asc' } }, { userId: 'asc' }],
          select: { user: personFields },
        },
      },
    },
  },
} satisfies Prisma.Ticket$groupsArgs;

const listInclude = {
  category: { select: { id: true, name: true } },
  requester: personFields,
  // Each row of the TicketAssignee table links the ticket to one person.
  assignees: assigneesInclude,
  // Each row of the TicketGroup table links the ticket to one whole group.
  groups: groupsInclude,
} satisfies Prisma.TicketInclude;

// Files, oldest first, with the person who uploaded each one.
const attachmentsInclude = {
  orderBy: { id: 'asc' },
  include: { uploadedBy: personFields },
} as const;

const detailInclude = {
  ...listInclude,
  createdBy: personFields,
  // Oldest first. The id grows with every row, so it also orders entries made in the same moment.
  events: {
    orderBy: { id: 'asc' },
    include: { actor: personFields, comment: { select: { body: true, isInternal: true } } },
  },
  // The conversation. A comment written together with a status change is shown inside
  // that history entry instead, so only comments without one (`event: { is: null }`).
  comments: {
    where: { event: { is: null } },
    orderBy: { id: 'asc' },
    include: { author: personFields, attachments: attachmentsInclude },
  },
  // Files on the ticket itself; a comment's files come with the comment.
  attachments: { ...attachmentsInclude, where: { commentId: null } },
} satisfies Prisma.TicketInclude;

// The types of what those includes return, so the mapping functions are fully typed.
type ListRow = Prisma.TicketGetPayload<{ include: typeof listInclude }>;
type DetailRow = Prisma.TicketGetPayload<{ include: typeof detailInclude }>;
type EventRow = DetailRow['events'][number];
type CommentRow = DetailRow['comments'][number];
type AttachmentRow = DetailRow['attachments'][number];

/**
 * One row of a list. `actor` decides whether the SLA comes along: Support and Admin get a
 * ticket's deadlines and whether they are missed (F-18), requesters don't. `now` is the
 * moment "overdue" is measured against.
 */
function toListItem(ticket: ListRow, actor: Actor, now = new Date()): TicketListItem {
  return {
    id: ticket.id,
    title: ticket.title,
    status: ticket.status,
    priority: ticket.priority,
    category: ticket.category,
    requester: ticket.requester,
    assignees: ticket.assignees.map((row) => row.user),
    groups: ticket.groups.map(({ group }) => ({
      id: group.id,
      name: group.name,
      isActive: group.isActive,
      members: group.members.map((member) => member.user),
    })),
    // Dates travel as ISO 8601 strings (docs/api-conventions.md §1).
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
    sla: isStaff(actor.role) ? slaState(ticket, now) : null,
  };
}

function toEvent(event: EventRow, actor: Actor): TicketEvent {
  // Status changes only ever come with public comments. Should one ever be linked to an
  // internal note, a requester still doesn't get to read it.
  const comment = event.comment?.isInternal && !canSeeInternal(actor) ? null : event.comment;
  // `details` is stored as free-form JSON, but this file is the only place that writes it,
  // always in the shape the shared schema describes, so the cast is safe.
  // One exception: assignment entries written before groups existed have no group lists.
  // They get empty ones here, so every ASSIGNEES_CHANGED entry has the same shape.
  const details =
    event.type === 'ASSIGNEES_CHANGED'
      ? { addedGroups: [], removedGroups: [], ...(event.details as Prisma.JsonObject) }
      : event.details;
  return {
    id: event.id,
    type: event.type,
    details,
    createdAt: event.createdAt.toISOString(),
    actor: event.actor,
    comment: comment?.body ?? null,
  } as TicketEvent;
}

function toAttachment(file: AttachmentRow): Attachment {
  // The storage key (where the file lies on disk) never leaves the server.
  return {
    id: file.id,
    fileName: file.fileName,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    uploadedBy: file.uploadedBy,
    createdAt: file.createdAt.toISOString(),
  };
}

function toComment(comment: CommentRow): TicketComment {
  return {
    id: comment.id,
    author: comment.author,
    body: comment.body,
    isInternal: comment.isInternal,
    createdAt: comment.createdAt.toISOString(),
    attachments: comment.attachments.map(toAttachment),
  };
}

function toDetail(ticket: DetailRow, actor: Actor): TicketDetail {
  // Requesters never receive internal notes, and so never their files either.
  const comments = ticket.comments.filter(
    (comment) => !comment.isInternal || canSeeInternal(actor),
  );
  return {
    ...toListItem(ticket, actor),
    description: ticket.description,
    closeReason: ticket.closeReason,
    createdBy: ticket.createdBy,
    resolvedAt: ticket.resolvedAt?.toISOString() ?? null,
    closedAt: ticket.closedAt?.toISOString() ?? null,
    events: ticket.events.map((event) => toEvent(event, actor)),
    comments: comments.map(toComment),
    attachments: ticket.attachments.map(toAttachment),
    // Whoever may see the ticket may see its rating: the requester their own, and the team.
    rating:
      ticket.rating !== null && ticket.ratedAt !== null
        ? {
            rating: ticket.rating,
            comment: ticket.ratingComment,
            ratedAt: ticket.ratedAt.toISOString(),
          }
        : null,
    // What this person may do next, worked out from the rules, so the page never has to.
    actions: ticketActions(ticket, actor),
  };
}

/** The whole ticket as the detail page shows it. */
async function loadDetail(id: number, actor: Actor): Promise<TicketDetail> {
  const ticket = await prisma.ticket.findUnique({ where: { id }, include: detailInclude });
  if (!ticket) throw new NotFoundError('Ticket not found.');
  return toDetail(ticket, actor);
}

/**
 * Loads the ticket for a change and checks the person may see it. Someone who may not
 * gets exactly the same 404 as for a number that doesn't exist, so nobody can find out
 * which tickets exist.
 */
async function loadVisibleTicket(id: number, actor: Actor) {
  const ticket = await prisma.ticket.findUnique({
    where: { id },
    include: { category: { select: { id: true, name: true } } },
  });
  if (!ticket || !canView(ticket, actor)) throw new NotFoundError('Ticket not found.');
  return ticket;
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

type ChangeEventType = Exclude<TicketEvent['type'], 'CREATED'>;

/**
 * Adds one entry to a ticket's history. `db` is the transaction the change itself runs
 * in (Prisma calls it `tx`), so the entry is saved together with the change or not at all.
 * Names are copied into `details`, so the history never needs extra look-ups later.
 * `actorId` is null when the system made the change (the automatic close).
 */
function addEvent(
  db: Prisma.TransactionClient,
  ticketId: number,
  actorId: number | null,
  type: ChangeEventType,
  details: Record<string, unknown>,
  commentId?: number,
) {
  return db.ticketEvent.create({
    data: { ticketId, actorId, type, details: details as Prisma.InputJsonObject, commentId },
  });
}

const CHANGED_MEANWHILE =
  'Someone else changed this ticket at the same moment. Reload it and try again.';
const TICKET_CLOSED = 'A closed ticket cannot be changed.';

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** One page of tickets. Requesters only ever get their own, whatever they ask for. */
export async function listTickets(
  actor: Actor,
  query: TicketListQuery,
): Promise<Page<TicketListItem>> {
  const {
    page,
    pageSize,
    status,
    priority,
    categoryId,
    assignee,
    createdFrom,
    createdTo,
    q,
    overdue,
  } = query;
  // One moment for the whole list, so "overdue" means the same in the filter and the rows.
  const now = new Date();

  // The conditions are combined with AND. A condition set to `undefined` is left out by Prisma.
  const conditions: Prisma.TicketWhereInput[] = [
    { status: status && { in: status } },
    { priority: priority && { in: priority } },
    { categoryId: categoryId && { in: categoryId } },
  ];

  // The access rule for lists: requesters see their own tickets and nothing else.
  if (!isStaff(actor.role)) conditions.push({ requesterId: actor.userId });

  // Past an SLA deadline (F-18). Requesters don't see deadlines, so for them the filter
  // does nothing: it must not tell them which of their tickets are late either.
  if (overdue && isStaff(actor.role)) conditions.push(overdueWhere(now));

  // A ticket can have several assignees and groups: `some` means "at least one row matches",
  // `none: {}` means "there are no such rows at all". Someone works on a ticket when they are
  // assigned themselves OR are a member of one of its groups.
  if (assignee === 'none') {
    conditions.push({ assignees: { none: {} }, groups: { none: {} } });
  } else if (assignee === 'queue') {
    conditions.push(inQueueOf(actor.userId));
  } else if (assignee !== undefined) {
    conditions.push(assignedTo(assignee === 'me' ? actor.userId : assignee));
  }

  // "Whole days, both included": from the start of the first day up to (not including) the
  // start of the day after the last one. Days are counted in UTC.
  if (createdFrom) {
    conditions.push({ createdAt: { gte: new Date(`${createdFrom}T00:00:00.000Z`) } });
  }
  if (createdTo) {
    const dayAfter = new Date(`${createdTo}T00:00:00.000Z`).getTime() + ONE_DAY_MS;
    conditions.push({ createdAt: { lt: new Date(dayAfter) } });
  }

  // How well each ticket matches the search, for the "relevance" sort.
  let ranks: Map<number, number> | null = null;
  if (q) {
    // A ticket is found when any of these matches:
    //   - full-text: all the words appear in its title, description or comments (internal
    //     notes only for Support and Admin), also as the start of a longer word;
    //   - the title contains the text as it was typed (finds "E-41" or a part of a word);
    //   - "42" or "#42" is the ticket's number.
    const found: Prisma.TicketWhereInput[] = [
      { title: { contains: escapeLikePattern(q), mode: 'insensitive' } },
    ];
    ranks = await searchTickets(q, {
      withInternalNotes: isStaff(actor.role),
      requesterId: isStaff(actor.role) ? undefined : actor.userId,
    });
    if (ranks) found.push({ id: { in: [...ranks.keys()] } });
    const number = Number(q.replace('#', ''));
    if (/^#?\d+$/.test(q) && number <= MAX_ID) found.push({ id: number });
    conditions.push({ OR: found });
  }

  const where: Prisma.TicketWhereInput = { AND: conditions };
  if (query.sort === 'assignees') {
    return listByAssignees(where, query.order, page, pageSize, actor, now);
  }
  if (query.sort === 'relevance' && ranks) {
    return listByRelevance(where, ranks, page, pageSize, actor, now);
  }

  // The id breaks ties, so tickets with the same value never jump between pages. In a
  // queue (F-24) the one that has waited longest comes first among equals.
  const tieBreak = assignee === 'queue' ? 'asc' : query.order;
  const orderBy: Prisma.TicketOrderByWithRelationInput[] =
    query.sort === 'id'
      ? [{ id: query.order }]
      : [ticketOrder(query.sort, query.order), { id: tieBreak }];

  const [total, tickets] = await Promise.all([
    prisma.ticket.count({ where }),
    prisma.ticket.findMany({
      where,
      include: listInclude,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return { items: tickets.map((ticket) => toListItem(ticket, actor, now)), page, pageSize, total };
}

/**
 * How Prisma sorts by one list column. Most are columns of the ticket itself; the
 * category and the requester are sorted by their names, through the relation.
 */
function ticketOrder(
  sort: Exclude<TicketSortField, 'assignees'>,
  order: 'asc' | 'desc',
): Prisma.TicketOrderByWithRelationInput {
  switch (sort) {
    // Without search words there is nothing to be relevant to: newest first, as usual.
    case 'relevance':
      return { createdAt: 'desc' };
    case 'category':
      return { category: { name: order } };
    case 'requester':
      return { requester: { fullName: order } };
    default:
      return { [sort]: order };
  }
}

// Compares names like a dictionary ("alpha" before "Bravo", "Team 2" before "Team 10"),
// as the database does for the other text columns.
const nameCollator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

/**
 * The list sorted by its Assignees column: by the first name shown there (the first person
 * assigned, or else the first group), with unassigned tickets at the end in both directions.
 *
 * The database can't sort by "the first of several related rows", so this one sort happens
 * here: the first name of every matching ticket is read, the list is sorted, and only the
 * requested page is then loaded in full. That is fine for the ~10,000 tickets of a help desk
 * (Step 10); a much bigger one would do this sort in an SQL query instead.
 *
 * Three flat queries with the same condition instead of one ticket query with its people and
 * groups inside: for those, Prisma would send every ticket id along (thousands), which is
 * slow (docs/architecture.md "Performance").
 */
async function listByAssignees(
  where: Prisma.TicketWhereInput,
  order: 'asc' | 'desc',
  page: number,
  pageSize: number,
  actor: Actor,
  now: Date,
): Promise<Page<TicketListItem>> {
  const [tickets, people, groups] = await Promise.all([
    prisma.ticket.findMany({ where, select: { id: true } }),
    prisma.ticketAssignee.findMany({
      where: { ticket: where },
      orderBy: assigneesInclude.orderBy,
      select: { ticketId: true, user: { select: { fullName: true } } },
    }),
    prisma.ticketGroup.findMany({
      where: { ticket: where },
      orderBy: groupsInclude.orderBy,
      select: { ticketId: true, group: { select: { name: true } } },
    }),
  ]);

  // The first name in each ticket's Assignees column: the first person assigned, or else
  // the first group. The rows come in assignment order, so the first one seen wins.
  const firstPerson = new Map<number, string>();
  for (const row of people) {
    if (!firstPerson.has(row.ticketId)) firstPerson.set(row.ticketId, row.user.fullName);
  }
  const firstGroup = new Map<number, string>();
  for (const row of groups) {
    if (!firstGroup.has(row.ticketId)) firstGroup.set(row.ticketId, row.group.name);
  }
  const firstName = (id: number) => firstPerson.get(id) ?? firstGroup.get(id) ?? null;

  const direction = order === 'asc' ? 1 : -1;
  const ids = tickets.map((ticket) => ticket.id);
  ids.sort((a, b) => {
    const x = firstName(a);
    const y = firstName(b);
    // Unassigned tickets go last whichever the direction.
    if (x === null && y !== null) return 1;
    if (y === null && x !== null) return -1;
    // Equal names (or both unassigned): the ticket number decides, in the same direction.
    const byName = x !== null && y !== null ? nameCollator.compare(x, y) : 0;
    return (byName || a - b) * direction;
  });

  return loadPage(ids, page, pageSize, actor, now);
}

/**
 * The search results sorted by how well they match, best first; equally good matches
 * newest first. Tickets found only by their number or a part of their title have no rank
 * and come after the full-text matches. Sorted here, like the Assignees column, since the
 * rank comes from a separate query.
 */
async function listByRelevance(
  where: Prisma.TicketWhereInput,
  ranks: Map<number, number>,
  page: number,
  pageSize: number,
  actor: Actor,
  now: Date,
): Promise<Page<TicketListItem>> {
  const rows = await prisma.ticket.findMany({ where, select: { id: true } });
  const rankOf = (id: number) => ranks.get(id) ?? 0;
  const ids = rows.map((row) => row.id).sort((a, b) => rankOf(b) - rankOf(a) || b - a);
  return loadPage(ids, page, pageSize, actor, now);
}

/** One page of these ticket ids, already in their order, loaded in full. */
async function loadPage(
  ids: number[],
  page: number,
  pageSize: number,
  actor: Actor,
  now: Date,
): Promise<Page<TicketListItem>> {
  const pageIds = ids.slice((page - 1) * pageSize, page * pageSize);
  const tickets = await prisma.ticket.findMany({
    where: { id: { in: pageIds } },
    include: listInclude,
  });
  // The database returns them in any order: put them back into the sorted order.
  tickets.sort((a, b) => pageIds.indexOf(a.id) - pageIds.indexOf(b.id));

  return {
    items: tickets.map((ticket) => toListItem(ticket, actor, now)),
    page,
    pageSize,
    total: ids.length,
  };
}

export async function getTicket(actor: Actor, id: number): Promise<TicketDetail> {
  // One query: the full ticket, checked with the same rule (and the same 404) as loadVisibleTicket.
  const ticket = await prisma.ticket.findUnique({ where: { id }, include: detailInclude });
  if (!ticket || !canView(ticket, actor)) throw new NotFoundError('Ticket not found.');
  return toDetail(ticket, actor);
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

export async function createTicket(
  actor: Actor,
  input: CreateTicketRequest,
): Promise<TicketDetail> {
  // Only Support and Admin may create a ticket for somebody else.
  if (!isStaff(actor.role) && input.requesterId !== undefined) {
    throw new ForbiddenError('Only Support and Admin can create a ticket for someone else.');
  }
  const requesterId = input.requesterId ?? actor.userId;

  const category = await prisma.category.findUnique({
    where: { id: input.categoryId },
    include: {
      team: {
        select: { id: true, name: true, isActive: true, _count: { select: { members: true } } },
      },
    },
  });
  if (!category || !category.isActive) {
    throw new ValidationError('The request contains invalid fields.', [
      { path: 'categoryId', message: 'Choose an existing, active category.' },
    ]);
  }

  // A ticket made on someone's behalf needs a real, active person to be for.
  if (requesterId !== actor.userId) {
    const requester = await prisma.user.findUnique({ where: { id: requesterId } });
    if (!requester || !requester.isActive) {
      throw new ValidationError('The request contains invalid fields.', [
        { path: 'requesterId', message: 'Choose an existing, active user.' },
      ]);
    }
  }

  // The ticket and its first history entry are written in one go (a "nested create"),
  // so there is never a ticket without a CREATED entry. Its SLA deadlines are its creation
  // time plus the targets of its priority (F-18), read in the same transaction.
  const ticket = await prisma.$transaction(async (tx) => {
    const createdAt = new Date();
    const deadlines = dueDates(createdAt, await targetFor(tx, input.priority));
    const created = await tx.ticket.create({
      data: {
        title: input.title,
        description: input.description,
        priority: input.priority,
        categoryId: category.id,
        requesterId,
        createdById: actor.userId,
        createdAt,
        ...deadlines,
        events: { create: { type: 'CREATED', actorId: actor.userId } },
      },
    });
    // Routing (F-24): a category with an active team sends the ticket to that team's queue.
    // The history shows it as done by the system, since nobody chose it. A team without
    // members would hide the ticket (it has a group, so it isn't "Unassigned", and it is in
    // nobody's queue), so then the ticket stays unassigned as without a team.
    const team = category.team;
    if (team?.isActive && team._count.members > 0) {
      await tx.ticketGroup.create({ data: { ticketId: created.id, groupId: team.id } });
      await addEvent(tx, created.id, null, 'ASSIGNEES_CHANGED', {
        added: [],
        removed: [],
        addedGroups: [{ id: team.id, name: team.name }],
        removedGroups: [],
      });
    }
    return created;
  });

  publish('ticket.created', { ticketId: ticket.id, actorId: actor.userId });
  publish('ticket.changed', { ticketId: ticket.id, requesterId });

  return loadDetail(ticket.id, actor);
}

// ---------------------------------------------------------------------------
// Edit title, description, priority, category
// ---------------------------------------------------------------------------

type CategoryRef = { id: number; name: string };

export async function updateTicket(
  actor: Actor,
  id: number,
  input: UpdateTicketRequest,
): Promise<TicketDetail> {
  const ticket = await loadVisibleTicket(id, actor);

  if (ticket.status === 'CLOSED') throw new ConflictError(TICKET_CLOSED);

  const touchesPriorityOrCategory = input.priority !== undefined || input.categoryId !== undefined;
  if (touchesPriorityOrCategory && !canEditPriorityAndCategory(ticket, actor)) {
    throw new ForbiddenError('Only Support and Admin can change the priority or the category.');
  }
  const touchesText = input.title !== undefined || input.description !== undefined;
  if (touchesText && !canEditText(ticket, actor)) {
    throw new ForbiddenError('You can no longer change the title or the description.');
  }

  // Only real changes count: a form that sends the unchanged values along changes nothing.
  const data: Prisma.TicketUncheckedUpdateManyInput = {};
  const editedFields: ('title' | 'description')[] = [];
  if (input.title !== undefined && input.title !== ticket.title) {
    data.title = input.title;
    editedFields.push('title');
  }
  if (input.description !== undefined && input.description !== ticket.description) {
    data.description = input.description;
    editedFields.push('description');
  }

  let priorityChange: { from: string; to: string } | undefined;
  if (input.priority !== undefined && input.priority !== ticket.priority) {
    priorityChange = { from: ticket.priority, to: input.priority };
    data.priority = input.priority;
  }

  let categoryChange: { from: CategoryRef; to: CategoryRef } | undefined;
  if (input.categoryId !== undefined && input.categoryId !== ticket.categoryId) {
    const newCategory = await prisma.category.findUnique({ where: { id: input.categoryId } });
    if (!newCategory || !newCategory.isActive) {
      throw new ValidationError('The request contains invalid fields.', [
        { path: 'categoryId', message: 'Choose an existing, active category.' },
      ]);
    }
    categoryChange = { from: ticket.category, to: { id: newCategory.id, name: newCategory.name } };
    data.categoryId = newCategory.id;
  }

  if (Object.keys(data).length === 0) return loadDetail(id, actor);

  await prisma.$transaction(async (tx) => {
    // The condition on the status also makes sure nobody closed the ticket in the meantime.
    const { count } = await tx.ticket.updateMany({ where: { id, status: ticket.status }, data });
    if (count === 0) throw new ConflictError(CHANGED_MEANWHILE);

    // New SLA deadlines (F-18): still counted from the ticket's creation, with the new
    // priority's targets, so a ticket that waited long becomes overdue at once when raised.
    // A deadline that was already met stays as it was: the first response was given, or
    // the ticket was resolved, in time for the deadline it had then. This happens after the
    // update above, which locked the ticket's row: a reply saved at the same moment either
    // came before (and its firstRespondedAt is seen here) or waits until this is done.
    if (input.priority !== undefined && priorityChange) {
      const deadlines = dueDates(ticket.createdAt, await targetFor(tx, input.priority));
      await tx.ticket.updateMany({
        where: { id, firstRespondedAt: null },
        data: { responseDueAt: deadlines.responseDueAt },
      });
      await tx.ticket.updateMany({
        where: { id, resolvedAt: null },
        data: { resolutionDueAt: deadlines.resolutionDueAt },
      });
    }

    // One history entry per kind of change.
    if (editedFields.length > 0) {
      await addEvent(tx, id, actor.userId, 'DETAILS_EDITED', { fields: editedFields });
    }
    if (priorityChange) {
      await addEvent(tx, id, actor.userId, 'PRIORITY_CHANGED', priorityChange);
    }
    if (categoryChange) {
      await addEvent(tx, id, actor.userId, 'CATEGORY_CHANGED', categoryChange);
    }
  });

  publish('ticket.changed', { ticketId: id, requesterId: ticket.requesterId });

  return loadDetail(id, actor);
}

/**
 * The tickets someone works on: assigned to them personally, or to a group they are a
 * member of now. The ticket list's "Assigned to me" and the profile statistics both use it,
 * so the two always count the same tickets.
 */
/**
 * A person's teams' queue (F-24): the active tickets assigned to a group they are in that
 * no person has taken yet. Taking one (or starting work on it) assigns someone personally,
 * and it leaves the queue.
 */
export function inQueueOf(userId: number): Prisma.TicketWhereInput {
  return {
    ...WAITING_TO_BE_TAKEN,
    groups: { some: { group: { members: { some: { userId } } } } },
  };
}

/** Active, and no person assigned: what makes a ticket of a group wait in its queue. */
export const WAITING_TO_BE_TAKEN = {
  status: { in: [...ACTIVE_STATUSES] },
  assignees: { none: {} },
} satisfies Prisma.TicketWhereInput;

export function assignedTo(userId: number): Prisma.TicketWhereInput {
  return {
    OR: [
      { assignees: { some: { userId } } },
      { groups: { some: { group: { members: { some: { userId } } } } } },
    ],
  };
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

/**
 * Records who is on the ticket at this moment (its personal assignees and the current
 * members of its groups) as having resolved or closed it, for the profile statistics
 * (F-22). Groups are a live link, so this copy keeps someone's past numbers from changing
 * when they join or leave a group later. A ticket resolved a second time, after being
 * reopened, keeps its first record (`skipDuplicates`).
 */
async function recordOutcomeMembers(
  tx: Prisma.TransactionClient,
  ticketId: number,
  outcome: 'RESOLVED' | 'CLOSED',
  at: Date,
): Promise<void> {
  const people = await tx.ticketAssignee.findMany({
    where: { ticketId },
    select: { userId: true },
  });
  const groupMembers = await tx.groupMember.findMany({
    where: { group: { tickets: { some: { ticketId } } } },
    select: { userId: true },
  });
  // A Set drops someone who is both assigned personally and in a group.
  const userIds = new Set([...people, ...groupMembers].map((row) => row.userId));
  await tx.ticketOutcomeMember.createMany({
    data: [...userIds].map((userId) => ({ ticketId, userId, outcome, recordedAt: at })),
    skipDuplicates: true,
  });
}

/**
 * Notes the ticket's first response (F-18) when this public comment is one: written by
 * Support or Admin, and not by the ticket's own requester (a Support user asking for help
 * themself). Only the first one counts, so a ticket that has one keeps it.
 */
async function recordFirstResponse(
  tx: Prisma.TransactionClient,
  ticket: { id: number; requesterId: number },
  actor: Actor,
  at: Date,
): Promise<void> {
  if (!isStaff(actor.role) || actor.userId === ticket.requesterId) return;
  await tx.ticket.updateMany({
    where: { id: ticket.id, firstRespondedAt: null },
    data: { firstRespondedAt: at },
  });
}

export async function changeStatus(
  actor: Actor,
  id: number,
  input: ChangeStatusRequest,
): Promise<TicketDetail> {
  const ticket = await loadVisibleTicket(id, actor);

  // The lifecycle table says whether this person may make this change right now.
  const rule = findTransition(ticket, actor, input.status);
  if (!rule) {
    throw new ConflictError(
      ticket.status === 'CLOSED'
        ? TICKET_CLOSED
        : `You cannot change this ticket from ${ticket.status} to ${input.status}.`,
    );
  }

  // ...and whether the request came with the comment or close reason the rule asks for.
  const problems = transitionInputProblems(rule, input);
  if (problems.length > 0) {
    throw new ValidationError('The request contains invalid fields.', problems);
  }

  // A transaction: everything inside succeeds together, or nothing is saved. It hands back
  // the id of the note written with the change, for the announcement below.
  const commentId = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const data: Prisma.TicketUncheckedUpdateManyInput = { status: input.status };
    if (input.status === 'RESOLVED') data.resolvedAt = now;
    // The requester says it is not solved after all: the ticket is no longer "resolved".
    if (ticket.status === 'RESOLVED' && input.status === 'IN_PROGRESS') data.resolvedAt = null;
    if (input.status === 'CLOSED') {
      data.closedAt = now;
      data.closeReason = input.closeReason ?? null;
    }

    // A conditional update: it only changes the ticket if it still has the status we read
    // above. If two people click at the same moment, the second finds 0 rows to change
    // and gets a 409, instead of silently repeating or undoing the first one's change.
    const { count } = await tx.ticket.updateMany({ where: { id, status: ticket.status }, data });
    if (count === 0) throw new ConflictError(CHANGED_MEANWHILE);

    // Who is on the ticket right now gets the credit for resolving or closing it.
    if (input.status === 'RESOLVED' || input.status === 'CLOSED') {
      await recordOutcomeMembers(tx, id, input.status, now);
    }

    // The note that came with the change is a public comment by this person.
    const comment = input.comment
      ? await tx.comment.create({
          data: { ticketId: id, authorId: actor.userId, body: input.comment, isInternal: false },
        })
      : undefined;
    if (comment) await recordFirstResponse(tx, ticket, actor, comment.createdAt);

    await addEvent(
      tx,
      id,
      actor.userId,
      'STATUS_CHANGED',
      { from: ticket.status, to: input.status, closeReason: input.closeReason ?? null },
      comment?.id,
    );

    // Starting work on a ticket no person is assigned to makes the person starting it
    // responsible: it takes the ticket out of its team's queue (F-24), and a ticket with
    // nobody at all gets someone. The team stays. Counted only now: the update above has
    // locked the ticket's row until this transaction ends, and setAssignees and takeTicket
    // lock it the same way, so nobody can be added or removed between the count and the start.
    if (ticket.status === 'NEW' && input.status === 'IN_PROGRESS') {
      const people = await tx.ticketAssignee.count({ where: { ticketId: id } });
      if (people === 0) {
        await tx.ticketAssignee.create({ data: { ticketId: id, userId: actor.userId } });
        const me = await tx.user.findUniqueOrThrow({
          where: { id: actor.userId },
          ...personFields,
        });
        await addEvent(tx, id, actor.userId, 'ASSIGNEES_CHANGED', {
          added: [me],
          removed: [],
          addedGroups: [],
          removedGroups: [],
        });
      }
    }
    return comment?.id ?? null;
  });

  publish('ticket.statusChanged', {
    ticketId: id,
    actorId: actor.userId,
    from: ticket.status,
    to: input.status,
    commentId,
  });
  publish('ticket.changed', { ticketId: id, requesterId: ticket.requesterId });

  return loadDetail(id, actor);
}

// ---------------------------------------------------------------------------
// Satisfaction rating
// ---------------------------------------------------------------------------

/**
 * The requester rates the solution (F-23): 1 to 5 stars and an optional comment, once.
 * Saved with a history entry; the rating can't be changed afterwards.
 */
export async function rateTicket(
  actor: Actor,
  id: number,
  input: RateTicketRequest,
): Promise<TicketDetail> {
  const ticket = await loadVisibleTicket(id, actor);
  const now = new Date();
  if (!canRate(ticket, actor, now)) {
    if (ticket.requesterId !== actor.userId) {
      throw new ForbiddenError('Only the person the ticket is for can rate the solution.');
    }
    throw new ConflictError(
      ticket.ratedAt !== null
        ? 'This ticket has been rated already.'
        : `This ticket cannot be rated: only a solved ticket can, until ${RATING_WINDOW_DAYS} days after it was closed.`,
    );
  }

  await prisma.$transaction(async (tx) => {
    // Only if it is still unrated and in the state we checked: two clicks at the same
    // moment, or a status change in between, give a 409 instead of a second rating.
    const { count } = await tx.ticket.updateMany({
      where: { id, status: ticket.status, ratedAt: null },
      data: { rating: input.rating, ratingComment: input.comment ?? null, ratedAt: now },
    });
    if (count === 0) throw new ConflictError(CHANGED_MEANWHILE);
    await addEvent(tx, id, actor.userId, 'RATED', { rating: input.rating });
  });

  publish('ticket.changed', { ticketId: id, requesterId: ticket.requesterId });
  return loadDetail(id, actor);
}

// ---------------------------------------------------------------------------
// Assignees
// ---------------------------------------------------------------------------

/** Do two lists of ids hold the same ids, in any order? (Each id is in a list only once.) */
function sameIds(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/**
 * Replaces the people and the groups working on the ticket with `input.assigneeIds` and
 * `input.groupIds` (the whole new lists, not just the changes). Everyone on the list must be
 * a Support or Admin user; everyone and every group newly added must also be active (a person
 * or group already assigned that was deactivated since may stay). One history entry records
 * who and which groups were added and removed.
 */
export async function setAssignees(
  actor: Actor,
  id: number,
  input: SetAssigneesRequest,
): Promise<TicketDetail> {
  const ticket = await loadVisibleTicket(id, actor);

  if (!isStaff(actor.role)) throw new ForbiddenError('Only Support and Admin can assign tickets.');
  if (!canAssign(ticket, actor)) throw new ConflictError(TICKET_CLOSED);

  const { assigneeIds: wantedIds, groupIds: wantedGroupIds } = input;
  // Only a ticket nobody has started working on may be left without anyone responsible.
  if (wantedIds.length === 0 && wantedGroupIds.length === 0 && !canHaveNoAssignee(ticket)) {
    throw new ConflictError('A ticket that is being worked on needs at least one assignee.');
  }

  // Four independent look-ups, run at the same time (Promise.all waits for all of them): who
  // and which groups are assigned now, with their names for the history entry, and every
  // person and group in the request.
  const [currentRows, users, currentGroupRows, groups] = await Promise.all([
    prisma.ticketAssignee.findMany({ where: { ticketId: id }, ...assigneesInclude }),
    prisma.user.findMany({
      where: { id: { in: wantedIds } },
      select: { id: true, fullName: true, role: true, isActive: true },
    }),
    prisma.ticketGroup.findMany({
      where: { ticketId: id },
      orderBy: groupsInclude.orderBy,
      select: { group: { select: { id: true, name: true } } },
    }),
    prisma.group.findMany({
      where: { id: { in: wantedGroupIds } },
      select: { id: true, name: true, isActive: true },
    }),
  ]);
  const current = currentRows.map((row) => row.user);
  const currentIds = current.map((person) => person.id);
  const currentGroups = currentGroupRows.map((row) => row.group);
  const currentGroupIds = currentGroups.map((group) => group.id);

  // Check each person, in the order of the request. Everyone must be a Support or Admin
  // user. Only people being newly added must also be active: someone already assigned
  // whose account was deactivated since may stay, so the others can still be changed
  // without first removing them.
  const wanted: Person[] = [];
  for (const userId of wantedIds) {
    const user = users.find((candidate) => candidate.id === userId);
    const alreadyAssigned = currentIds.includes(userId);
    if (!user || !isStaff(user.role) || (!alreadyAssigned && !user.isActive)) {
      throw new ValidationError('The request contains invalid fields.', [
        { path: 'assigneeIds', message: 'Choose active Support or Admin users only.' },
      ]);
    }
    wanted.push({ id: user.id, fullName: user.fullName });
  }

  // The same for the groups: they must exist, and newly added ones must be active.
  const wantedGroups: GroupRef[] = [];
  for (const groupId of wantedGroupIds) {
    const group = groups.find((candidate) => candidate.id === groupId);
    const alreadyAssigned = currentGroupIds.includes(groupId);
    if (!group || (!alreadyAssigned && !group.isActive)) {
      throw new ValidationError('The request contains invalid fields.', [
        { path: 'groupIds', message: 'Choose active groups only.' },
      ]);
    }
    wantedGroups.push({ id: group.id, name: group.name });
  }

  // The differences between the old and new lists. Someone (or a group) on both stays
  // assigned, with the time they were first assigned.
  const added = wanted.filter((person) => !currentIds.includes(person.id));
  const removed = current.filter((person) => !wantedIds.includes(person.id));
  const addedGroups = wantedGroups.filter((group) => !currentGroupIds.includes(group.id));
  const removedGroups = currentGroups.filter((group) => !wantedGroupIds.includes(group.id));

  // The same people and groups as before (in any order) changes nothing.
  const changes = added.length + removed.length + addedGroups.length + removedGroups.length;
  if (changes === 0) return loadDetail(id, actor);

  await prisma.$transaction(async (tx) => {
    // The conditional update, as in changeStatus: it refuses if the ticket was started or
    // closed in the meantime. It also locks the ticket's row until this transaction ends,
    // so nobody else can change the assignees while this one does.
    const { count } = await tx.ticket.updateMany({
      where: { id, status: ticket.status },
      data: { updatedAt: new Date() },
    });
    if (count === 0) throw new ConflictError(CHANGED_MEANWHILE);

    // Did someone change the people or groups just before the lock? Then the differences
    // were worked out from old lists, so refuse rather than save a wrong history entry.
    const nowAssigned = await tx.ticketAssignee.findMany({
      where: { ticketId: id },
      select: { userId: true },
    });
    const nowGroups = await tx.ticketGroup.findMany({
      where: { ticketId: id },
      select: { groupId: true },
    });
    const unchanged =
      sameIds(
        nowAssigned.map((row) => row.userId),
        currentIds,
      ) &&
      sameIds(
        nowGroups.map((row) => row.groupId),
        currentGroupIds,
      );
    if (!unchanged) throw new ConflictError(CHANGED_MEANWHILE);

    await tx.ticketAssignee.deleteMany({
      where: { ticketId: id, userId: { in: removed.map((person) => person.id) } },
    });
    await tx.ticketAssignee.createMany({
      data: added.map((person) => ({ ticketId: id, userId: person.id })),
    });
    await tx.ticketGroup.deleteMany({
      where: { ticketId: id, groupId: { in: removedGroups.map((group) => group.id) } },
    });
    await tx.ticketGroup.createMany({
      data: addedGroups.map((group) => ({ ticketId: id, groupId: group.id })),
    });
    // Group names are copied, like people's names, so a renamed group keeps its old name here.
    await addEvent(tx, id, actor.userId, 'ASSIGNEES_CHANGED', {
      added,
      removed,
      addedGroups,
      removedGroups,
    });
  });

  // Only people and groups that were added hear about it; being taken off is not announced.
  if (added.length > 0 || addedGroups.length > 0) {
    publish('ticket.assigned', {
      ticketId: id,
      actorId: actor.userId,
      userIds: added.map((person) => person.id),
      groupIds: addedGroups.map((group) => group.id),
    });
  }
  publish('ticket.changed', { ticketId: id, requesterId: ticket.requesterId });

  return loadDetail(id, actor);
}

/**
 * Takes a ticket from a team's queue (F-24): the person becomes its personal assignee and
 * the team stays on it. Only while no person is assigned yet: if someone was quicker, the
 * answer says who, instead of quietly putting two people on it.
 */
export async function takeTicket(actor: Actor, id: number): Promise<TicketDetail> {
  const ticket = await loadVisibleTicket(id, actor);
  if (!isStaff(actor.role)) throw new ForbiddenError('Only Support and Admin can take a ticket.');
  if (!canAssign(ticket, actor)) throw new ConflictError(TICKET_CLOSED);

  await prisma.$transaction(async (tx) => {
    // Locks the ticket's row, as in setAssignees, so two people taking it at the same
    // moment are handled one after the other: the second one sees the first.
    const { count } = await tx.ticket.updateMany({
      where: { id, status: ticket.status },
      data: { updatedAt: new Date() },
    });
    if (count === 0) throw new ConflictError(CHANGED_MEANWHILE);

    const people = await tx.ticketAssignee.findMany({
      where: { ticketId: id },
      ...assigneesInclude,
    });
    if (people.length > 0) {
      const names = people.map((row) => row.user.fullName).join(', ');
      throw new ConflictError(`This ticket has been taken already: ${names}.`);
    }
    await tx.ticketAssignee.create({ data: { ticketId: id, userId: actor.userId } });
    const me = await tx.user.findUniqueOrThrow({ where: { id: actor.userId }, ...personFields });
    await addEvent(tx, id, actor.userId, 'ASSIGNEES_CHANGED', {
      added: [me],
      removed: [],
      addedGroups: [],
      removedGroups: [],
    });
  });

  // Nobody is told: the only person added is the one who did it.
  publish('ticket.changed', { ticketId: id, requesterId: ticket.requesterId });
  return loadDetail(id, actor);
}

// ---------------------------------------------------------------------------
// Comments and files
// ---------------------------------------------------------------------------

/** The Attachment rows for files just written to disk. */
function attachmentRows(stored: StoredFile[], ticketId: number, uploadedById: number) {
  return stored.map((file) => ({ ...file, ticketId, uploadedById }));
}

/**
 * A public comment or an internal note, with up to five files. A requester answering a
 * ticket that waits for them puts it back to "In progress", so Support sees the answer.
 */
export async function addComment(
  actor: Actor,
  id: number,
  input: CreateCommentRequest,
  files: CheckedFile[],
): Promise<TicketDetail> {
  const ticket = await loadVisibleTicket(id, actor);

  if (ticket.status === 'CLOSED') throw new ConflictError(TICKET_CLOSED);
  if (input.isInternal) {
    if (!canAddInternalNote(ticket, actor)) {
      throw new ForbiddenError('Only Support and Admin can write internal notes.');
    }
  } else if (!canComment(ticket, actor)) {
    // The only case left: the requester on a resolved ticket. Confirming or reopening
    // it is a deliberate choice, made with the status buttons (which take a comment too).
    throw new ConflictError(
      'This ticket is resolved. Confirm the solution or reopen the ticket with a comment.',
    );
  }

  // "The requester" is the person the ticket is for, whatever their role: a Support user
  // who asked for help themselves answers as the requester too (as in ticket-status.ts).
  const reopensForSupport =
    !input.isInternal &&
    actor.userId === ticket.requesterId &&
    ticket.status === 'WAITING_ON_REQUESTER';

  const comment = await storeFiles(files, (stored) =>
    prisma.$transaction(async (tx) => {
      // A conditional update, as in changeStatus: it only applies if the status is still the
      // one checked above, so a comment never lands on a ticket closed in the meantime.
      // Even without a status change it records the activity in `updatedAt`.
      const { count } = await tx.ticket.updateMany({
        where: { id, status: ticket.status },
        data: reopensForSupport ? { status: 'IN_PROGRESS' } : { updatedAt: new Date() },
      });
      if (count === 0) throw new ConflictError(CHANGED_MEANWHILE);

      // The comment and its files' rows in one go (a "nested create").
      const created = await tx.comment.create({
        data: {
          ticketId: id,
          authorId: actor.userId,
          body: input.body,
          isInternal: input.isInternal,
          attachments: { create: attachmentRows(stored, id, actor.userId) },
        },
      });
      if (!input.isInternal) await recordFirstResponse(tx, ticket, actor, created.createdAt);

      if (reopensForSupport) {
        await addEvent(tx, id, actor.userId, 'STATUS_CHANGED', {
          from: 'WAITING_ON_REQUESTER',
          to: 'IN_PROGRESS',
          closeReason: null,
        });
      }
      return created;
    }),
  );

  // A requester's answer that puts the ticket back to "In progress" is announced as the
  // comment it is, not as a status change as well: one event, one notification per person.
  publish('ticket.commented', { ticketId: id, actorId: actor.userId, commentId: comment.id });
  publish('ticket.changed', { ticketId: id, requesterId: ticket.requesterId });

  return loadDetail(id, actor);
}

/** Files on the ticket itself, e.g. a screenshot that belongs to the description. */
export async function addTicketAttachments(
  actor: Actor,
  id: number,
  files: CheckedFile[],
): Promise<TicketDetail> {
  const ticket = await loadVisibleTicket(id, actor);

  if (ticket.status === 'CLOSED') throw new ConflictError(TICKET_CLOSED);
  if (!canAttachToTicket(ticket, actor)) {
    throw new ForbiddenError('You can no longer add files to this ticket.');
  }

  await storeFiles(files, (stored) =>
    prisma.$transaction(async (tx) => {
      // Same check as for a comment: the status must still be the one the rules saw.
      const { count } = await tx.ticket.updateMany({
        where: { id, status: ticket.status },
        data: { updatedAt: new Date() },
      });
      if (count === 0) throw new ConflictError(CHANGED_MEANWHILE);

      await tx.attachment.createMany({ data: attachmentRows(stored, id, actor.userId) });
    }),
  );

  publish('ticket.changed', { ticketId: id, requesterId: ticket.requesterId });

  return loadDetail(id, actor);
}

// ---------------------------------------------------------------------------
// Automatic close
// ---------------------------------------------------------------------------

/**
 * Closes every ticket that has been Resolved for AUTO_CLOSE_AFTER_DAYS days or longer
 * without the requester confirming or reopening it. The history shows no person for it
 * (actor null): the system did it. Runs at start-up and then hourly (server.ts).
 * Returns how many tickets it closed.
 */
export async function closeStaleResolvedTickets(now = new Date()): Promise<number> {
  const resolvedBefore = new Date(now.getTime() - AUTO_CLOSE_AFTER_DAYS * ONE_DAY_MS);
  const stale = { status: 'RESOLVED', resolvedAt: { lte: resolvedBefore } } as const;
  const tickets = await prisma.ticket.findMany({
    where: stale,
    select: { id: true, requesterId: true },
  });

  let closed = 0;
  // One short transaction per ticket: its close and its history entry, saved together.
  for (const { id, requesterId } of tickets) {
    const changed = await prisma.$transaction(async (tx) => {
      // Conditional again: if the requester reopened or confirmed it a moment ago, skip it.
      const { count } = await tx.ticket.updateMany({
        where: { id, ...stale },
        data: { status: 'CLOSED', closedAt: now, closeReason: null },
      });
      if (count === 0) return false;

      await recordOutcomeMembers(tx, id, 'CLOSED', now);
      await addEvent(tx, id, null, 'STATUS_CHANGED', {
        from: 'RESOLVED',
        to: 'CLOSED',
        closeReason: null,
      });
      return true;
    });
    if (changed) {
      closed += 1;
      // No actor: the system did it.
      publish('ticket.statusChanged', {
        ticketId: id,
        actorId: null,
        from: 'RESOLVED',
        to: 'CLOSED',
        commentId: null,
      });
      publish('ticket.changed', { ticketId: id, requesterId });
    }
  }
  return closed;
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

/**
 * Deletes a ticket for good. Its comments, history and attachment rows go with it
 * (onDelete: Cascade); the files themselves are then deleted from disk.
 */
export async function deleteTicket(actor: Actor, id: number): Promise<void> {
  const ticket = await loadVisibleTicket(id, actor);
  if (!canDelete(actor)) throw new ForbiddenError('Only an admin can delete a ticket.');

  const files = await prisma.$transaction(async (tx) => {
    // Touching the ticket first locks its row until this transaction ends. A comment or
    // upload saved at the same moment also updates that row, so it either finishes before
    // (and its file is in the list below) or waits, finds the ticket gone and removes its
    // own file. Without the lock, such a file could be left on disk with no row.
    const { count } = await tx.ticket.updateMany({
      where: { id },
      data: { updatedAt: new Date() },
    });
    if (count === 0) throw new NotFoundError('Ticket not found.');

    // Once the rows are gone nothing says where the files are, so look that up first.
    const stored = await tx.attachment.findMany({
      where: { ticketId: id },
      select: { storageKey: true },
    });
    await tx.ticket.delete({ where: { id } });
    return stored;
  });

  await deleteStoredFiles(files.map((file) => file.storageKey));
  publish('ticket.changed', { ticketId: id, requesterId: ticket.requesterId });

  // The ticket itself is gone, so the audit entry keeps its title for the record.
  await recordAudit({
    actorId: actor.userId,
    action: 'TICKET_DELETED',
    entityType: 'Ticket',
    entityId: id,
    details: { title: ticket.title },
  });
}
