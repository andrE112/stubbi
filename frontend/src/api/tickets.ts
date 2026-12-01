import {
  DEFAULT_PAGE_SIZE,
  pageSchema,
  ticketDetailSchema,
  ticketListItemSchema,
} from '@stubbi/shared';
import type {
  ChangeStatusRequest,
  RateTicketRequest,
  CreateTicketRequest,
  Page,
  SetAssigneesRequest,
  TicketDetail,
  TicketListItem,
  TicketListQuery,
  TicketPriority,
  TicketStatus,
  UpdateTicketRequest,
} from '@stubbi/shared';
import { apiFetch } from './client.ts';

// Wrappers around the /api/tickets endpoints (docs/api-conventions.md).
// Each one only builds the request and lets the shared Zod schema check the answer.

const ticketPageSchema = pageSchema(ticketListItemSchema);

// A DELETE answers "204 No Content": nothing to parse, so this "schema" accepts anything.
const noContent = { parse: (): void => undefined };

/**
 * The filters the ticket list understands. Anything left out is not filtered.
 * (The API accepts several statuses or priorities at once; the screen offers one.)
 */
export type TicketFilters = {
  /** One status, or several for "any of these" (the dashboards ask for all active ones). */
  status?: TicketStatus | readonly TicketStatus[];
  priority?: TicketPriority;
  categoryId?: number;
  /** `me`, `none` or a user's id. */
  /** `queue`: my teams' queue (F-24). */
  assignee?: 'me' | 'none' | 'queue' | number;
  /** Calendar days, YYYY-MM-DD. */
  createdFrom?: string;
  createdTo?: string;
  q?: string;
  sort?: TicketListQuery['sort'];
  order?: TicketListQuery['order'];
  page?: number;
  /** How many tickets per page; the API's own default (20) when left out. */
  pageSize?: number;
  /** Only tickets past an SLA deadline (Support and Admin). */
  overdue?: boolean;
};

/** GET /api/tickets, e.g. `/tickets?status=NEW&assignee=me&page=2`. */
export function listTickets(filters: TicketFilters = {}): Promise<Page<TicketListItem>> {
  // URLSearchParams takes care of escaping, so a search text like "a&b" stays safe.
  const params = new URLSearchParams();
  // A parameter given several times means "any of these": status=NEW&status=IN_PROGRESS.
  for (const status of [filters.status ?? []].flat()) params.append('status', status);
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.categoryId) params.set('categoryId', String(filters.categoryId));
  if (filters.assignee !== undefined) params.set('assignee', String(filters.assignee));
  if (filters.createdFrom) params.set('createdFrom', filters.createdFrom);
  if (filters.createdTo) params.set('createdTo', filters.createdTo);
  if (filters.q) params.set('q', filters.q);
  if (filters.sort) params.set('sort', filters.sort);
  if (filters.order) params.set('order', filters.order);
  // Page 1 is what the API assumes when `page` is missing, so it is left out.
  if (filters.page && filters.page > 1) params.set('page', String(filters.page));
  // The usual page size is what the API assumes when it is missing, so it is left out too.
  if (filters.pageSize && filters.pageSize !== DEFAULT_PAGE_SIZE) {
    params.set('pageSize', String(filters.pageSize));
  }
  if (filters.overdue) params.set('overdue', 'true');

  const query = params.toString();
  return apiFetch(query ? `/tickets?${query}` : '/tickets', ticketPageSchema);
}

/** GET /api/tickets/:id. A ticket the person may not see is answered with 404. */
export function getTicket(id: number): Promise<TicketDetail> {
  return apiFetch(`/tickets/${id}`, ticketDetailSchema);
}

// Every request below sends JSON, and every answer is the updated ticket.
function sendJson(method: string, body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

/** POST /api/tickets. */
export function createTicket(data: CreateTicketRequest): Promise<TicketDetail> {
  return apiFetch('/tickets', ticketDetailSchema, sendJson('POST', data));
}

/** PATCH /api/tickets/:id. Send only the fields that change. */
export function updateTicket(id: number, data: UpdateTicketRequest): Promise<TicketDetail> {
  return apiFetch(`/tickets/${id}`, ticketDetailSchema, sendJson('PATCH', data));
}

/** POST /api/tickets/:id/status. */
export function changeTicketStatus(id: number, data: ChangeStatusRequest): Promise<TicketDetail> {
  return apiFetch(`/tickets/${id}/status`, ticketDetailSchema, sendJson('POST', data));
}

/** POST /api/tickets/:id/take: assigns me personally, from a team's queue (F-24). */
export function takeTicket(id: number): Promise<TicketDetail> {
  return apiFetch(`/tickets/${id}/take`, ticketDetailSchema, { method: 'POST' });
}

/** POST /api/tickets/:id/rating: the requester rates the solution, once (F-23). */
export function rateTicket(id: number, data: RateTicketRequest): Promise<TicketDetail> {
  return apiFetch(`/tickets/${id}/rating`, ticketDetailSchema, sendJson('POST', data));
}

/**
 * PUT /api/tickets/:id/assignees with the complete new list of assignees. PUT means
 * "replace": the list sent is the whole new list, so adding or removing one person sends
 * everyone who should stay too. An empty list leaves the ticket unassigned.
 */
export function setAssignees(id: number, data: SetAssigneesRequest): Promise<TicketDetail> {
  return apiFetch(`/tickets/${id}/assignees`, ticketDetailSchema, sendJson('PUT', data));
}

/**
 * POST /api/tickets/:id/comments. The form carries `body`, `isInternal` ("true" or
 * "false") and up to five files under the name `files`. A FormData body is sent as
 * multipart/form-data: the format a browser uses for forms with files.
 */
export function addComment(id: number, formData: FormData): Promise<TicketDetail> {
  return apiFetch(`/tickets/${id}/comments`, ticketDetailSchema, {
    method: 'POST',
    body: formData,
  });
}

/** POST /api/tickets/:id/attachments: files for the ticket itself, not for a comment. */
export function uploadTicketAttachments(id: number, files: File[]): Promise<TicketDetail> {
  const formData = new FormData();
  for (const file of files) {
    formData.append('files', file);
  }
  return apiFetch(`/tickets/${id}/attachments`, ticketDetailSchema, {
    method: 'POST',
    body: formData,
  });
}

/** DELETE /api/tickets/:id (admin only). */
export function deleteTicket(id: number): Promise<void> {
  return apiFetch(`/tickets/${id}`, noContent, { method: 'DELETE' });
}
