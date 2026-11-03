import type { TicketActions, TicketDetail, TicketListItem } from '@stubbi/shared';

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
    assignee: null,
    createdAt: '2026-11-02T09:00:00.000Z',
    updatedAt: '2026-11-02T10:00:00.000Z',
    ...overrides,
  };
}

/** What nobody may do: the actions of a person who can only look at the ticket. */
export const noActions: TicketActions = {
  canEditText: false,
  canEditPriorityAndCategory: false,
  canAssign: false,
  canDelete: false,
  transitions: [],
};

/** A full ticket, with only a CREATED event in its history and no actions. */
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
    actions: noActions,
    ...overrides,
  };
}

export function ticketPage(items: TicketListItem[], total = items.length) {
  return Response.json({ items, page: 1, pageSize: 20, total });
}
