import type {
  TicketSla,
  Attachment,
  PublicUser,
  TicketActions,
  TicketComment,
  TicketDetail,
  TicketListItem,
} from '@stubbi/shared';
import { stubApiAs } from './stubApi.ts';
import type { StubbedEndpoints } from './stubApi.ts';

// Ready-made tickets for the ticket page tests, in the shape the API answers with.

/** A list row: a new, medium priority ticket of Rita's in the "Hardware" category. */
export function makeListItem(overrides: Partial<TicketListItem> = {}): TicketListItem {
  return {
    id: 12,
    title: 'Printer on floor 2 is jammed',
    status: 'NEW',
    priority: 'MEDIUM',
    category: { id: 1, name: 'Hardware' },
    requester: { id: 2, fullName: 'Rita Requester' },
    assignees: [],
    groups: [],
    createdAt: '2026-11-02T09:00:00.000Z',
    updatedAt: '2026-11-02T10:00:00.000Z',
    // As a requester gets it; tests of Support's view give one with `makeSla()`.
    sla: null,
    ...overrides,
  };
}

/** What nobody may do: the actions of a person who can only look at the ticket. */
export const noActions: TicketActions = {
  canEditText: false,
  canEditPriorityAndCategory: false,
  canAssign: false,
  canDelete: false,
  canComment: false,
  canAddInternalNote: false,
  canAttachToTicket: false,
  canRate: false,
  canTake: false,
  transitions: [],
};

/** A full ticket, with only a CREATED event in its history, no comments, no files and no actions. */
export function makeDetail(overrides: Partial<TicketDetail> = {}): TicketDetail {
  return {
    ...makeListItem(),
    description: 'The paper is stuck.\nPlease send someone.',
    closeReason: null,
    createdBy: { id: 2, fullName: 'Rita Requester' },
    resolvedAt: null,
    closedAt: null,
    events: [
      {
        id: 1,
        type: 'CREATED',
        details: null,
        actor: { id: 2, fullName: 'Rita Requester' },
        comment: null,
        createdAt: '2026-11-02T09:00:00.000Z',
      },
    ],
    comments: [],
    attachments: [],
    rating: null,
    actions: noActions,
    ...overrides,
  };
}

/** A file as the API describes it: Rita's 2 KB "photo.png". */
export function makeAttachment(overrides: Partial<Attachment> = {}): Attachment {
  return {
    id: 5,
    fileName: 'photo.png',
    mimeType: 'image/png',
    sizeBytes: 2048,
    uploadedBy: { id: 2, fullName: 'Rita Requester' },
    createdAt: '2026-11-02T09:00:00.000Z',
    ...overrides,
  };
}

/** A public comment of Rita's without files. */
export function makeComment(overrides: Partial<TicketComment> = {}): TicketComment {
  return {
    id: 1,
    author: { id: 2, fullName: 'Rita Requester' },
    body: 'It is still jammed.',
    isInternal: false,
    createdAt: '2026-11-02T09:30:00.000Z',
    attachments: [],
    ...overrides,
  };
}

/**
 * A file as the browser's file picker gives it. `size` is set directly, so a test can
 * pretend to have a 20 MB file without filling 20 MB of memory.
 */
export function makeFile(name: string, size = 1000): File {
  const file = new File(['x'], name);
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

export function ticketPage(items: TicketListItem[], total = items.length) {
  return Response.json({ items, page: 1, pageSize: 20, total });
}

/**
 * stubApiAs() for the ticket page: its loader also asks every person for the active
 * groups (they can be @-mentioned), so GET /api/groups/options answers with none unless
 * the test lists it itself.
 */
export function stubTicketApiAs(user: PublicUser, endpoints: StubbedEndpoints) {
  return stubApiAs(user, { 'GET /api/groups/options': () => Response.json([]), ...endpoints });
}

/** A ticket's SLA as Support sees it: due later today, nothing missed yet. */
export function makeSla(overrides: Partial<TicketSla> = {}): TicketSla {
  return {
    responseDueAt: '2026-11-02T17:00:00.000Z',
    resolutionDueAt: '2026-11-05T09:00:00.000Z',
    firstRespondedAt: null,
    responseOverdue: false,
    resolutionOverdue: false,
    ...overrides,
  };
}
