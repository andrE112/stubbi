// Table-driven tests for the permissions matrix (docs/vision-and-features.md §8).
import { describe, expect, it } from 'vitest';
import type { TicketStatus } from '@stubbi/shared';
import {
  canAssign,
  canDelete,
  canEditPriorityAndCategory,
  canEditText,
  canUnassign,
  canView,
  ticketActions,
} from './tickets.policy.ts';
import type { Actor } from './ticket-status.ts';

const REQUESTER_ID = 10;
const owner: Actor = { userId: REQUESTER_ID, role: 'REQUESTER' };
const otherRequester: Actor = { userId: 11, role: 'REQUESTER' };
const support: Actor = { userId: 20, role: 'SUPPORT' };
const admin: Actor = { userId: 30, role: 'ADMIN' };

function ticket(status: TicketStatus) {
  return { status, requesterId: REQUESTER_ID };
}

const OPEN: TicketStatus[] = ['NEW', 'IN_PROGRESS', 'WAITING_ON_REQUESTER', 'RESOLVED'];

describe('seeing a ticket', () => {
  it('shows a requester only their own tickets', () => {
    expect(canView(ticket('NEW'), owner)).toBe(true);
    expect(canView(ticket('NEW'), otherRequester)).toBe(false);
  });

  it('shows Support and Admin every ticket', () => {
    expect(canView(ticket('CLOSED'), support)).toBe(true);
    expect(canView(ticket('CLOSED'), admin)).toBe(true);
  });
});

describe('editing title and description', () => {
  it.each([
    // status, owner, other requester, support, admin
    ['NEW', true, false, true, true],
    ['IN_PROGRESS', false, false, true, true],
    ['WAITING_ON_REQUESTER', false, false, true, true],
    ['RESOLVED', false, false, true, true],
    ['CLOSED', false, false, false, false],
  ] as const)('while %s', (status, byOwner, byOther, bySupport, byAdmin) => {
    expect(canEditText(ticket(status), owner)).toBe(byOwner);
    expect(canEditText(ticket(status), otherRequester)).toBe(byOther);
    expect(canEditText(ticket(status), support)).toBe(bySupport);
    expect(canEditText(ticket(status), admin)).toBe(byAdmin);
  });
});

describe('priority, category and assignment', () => {
  it('are for Support and Admin on any ticket that is not closed', () => {
    for (const status of OPEN) {
      for (const actor of [support, admin]) {
        expect(canEditPriorityAndCategory(ticket(status), actor)).toBe(true);
        expect(canAssign(ticket(status), actor)).toBe(true);
      }
    }
  });

  it('are never for requesters, not even on their own ticket', () => {
    for (const status of OPEN) {
      expect(canEditPriorityAndCategory(ticket(status), owner)).toBe(false);
      expect(canAssign(ticket(status), owner)).toBe(false);
    }
  });

  it('stop once a ticket is closed', () => {
    expect(canEditPriorityAndCategory(ticket('CLOSED'), admin)).toBe(false);
    expect(canAssign(ticket('CLOSED'), admin)).toBe(false);
  });

  it('allow removing the assignee only before work has started', () => {
    expect(canUnassign(ticket('NEW'))).toBe(true);
    expect(canUnassign(ticket('IN_PROGRESS'))).toBe(false);
    expect(canUnassign(ticket('WAITING_ON_REQUESTER'))).toBe(false);
  });
});

describe('deleting', () => {
  it('is for admins only', () => {
    expect(canDelete(admin)).toBe(true);
    expect(canDelete(support)).toBe(false);
    expect(canDelete(owner)).toBe(false);
  });
});

describe('the actions sent to the ticket page', () => {
  it('match the individual rules', () => {
    expect(ticketActions(ticket('NEW'), owner)).toEqual({
      canEditText: true,
      canEditPriorityAndCategory: false,
      canAssign: false,
      canDelete: false,
      transitions: [],
    });

    const forSupport = ticketActions(ticket('IN_PROGRESS'), support);
    expect(forSupport.canAssign).toBe(true);
    expect(forSupport.transitions.map((option) => option.to).sort()).toEqual([
      'CLOSED',
      'RESOLVED',
      'WAITING_ON_REQUESTER',
    ]);
  });
});
