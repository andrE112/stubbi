// Table-driven tests for the permissions matrix (docs/vision-and-features.md §8).
import { describe, expect, it } from 'vitest';
import type { TicketStatus } from '@stubbi/shared';
import {
  canAssign,
  canDelete,
  canEditPriorityAndCategory,
  canEditText,
  canHaveNoAssignee,
  canView,
  canAddInternalNote,
  canAttachToTicket,
  canRate,
  canTake,
  canComment,
  canSeeInternal,
  ticketActions,
} from './tickets.policy.ts';
import type { Actor } from './ticket-status.ts';

const REQUESTER_ID = 10;
const owner: Actor = { userId: REQUESTER_ID, role: 'REQUESTER' };
const otherRequester: Actor = { userId: 11, role: 'REQUESTER' };
const support: Actor = { userId: 20, role: 'SUPPORT' };
const admin: Actor = { userId: 30, role: 'ADMIN' };

function ticket(status: TicketStatus) {
  return {
    status,
    requesterId: REQUESTER_ID,
    closeReason: null,
    closedAt: null,
    ratedAt: null,
    assignees: [],
  };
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
    expect(canHaveNoAssignee(ticket('NEW'))).toBe(true);
    expect(canHaveNoAssignee(ticket('IN_PROGRESS'))).toBe(false);
    expect(canHaveNoAssignee(ticket('WAITING_ON_REQUESTER'))).toBe(false);
  });
});

describe('deleting', () => {
  it('is for admins only', () => {
    expect(canDelete(admin)).toBe(true);
    expect(canDelete(support)).toBe(false);
    expect(canDelete(owner)).toBe(false);
  });
});

describe('comments and internal notes', () => {
  it.each([
    // status, owner, other requester, support, admin
    ['NEW', true, false, true, true],
    ['IN_PROGRESS', true, false, true, true],
    ['WAITING_ON_REQUESTER', true, false, true, true],
    // Resolved: the requester confirms or reopens instead (both with an optional/required comment).
    ['RESOLVED', false, false, true, true],
    ['CLOSED', false, false, false, false],
  ] as const)('public comment on a %s ticket', (status, own, other, sup, adm) => {
    expect(canComment(ticket(status), owner)).toBe(own);
    expect(canComment(ticket(status), otherRequester)).toBe(other);
    expect(canComment(ticket(status), support)).toBe(sup);
    expect(canComment(ticket(status), admin)).toBe(adm);
  });

  it('lets only Support and Admin write and read internal notes', () => {
    for (const status of OPEN) {
      expect(canAddInternalNote(ticket(status), owner)).toBe(false);
      expect(canAddInternalNote(ticket(status), support)).toBe(true);
      expect(canAddInternalNote(ticket(status), admin)).toBe(true);
    }
    expect(canAddInternalNote(ticket('CLOSED'), support)).toBe(false);

    expect(canSeeInternal(owner)).toBe(false);
    expect(canSeeInternal(support)).toBe(true);
    expect(canSeeInternal(admin)).toBe(true);
  });

  it('lets the same people attach files to the ticket who may edit its description', () => {
    expect(canAttachToTicket(ticket('NEW'), owner)).toBe(true);
    expect(canAttachToTicket(ticket('IN_PROGRESS'), owner)).toBe(false);
    expect(canAttachToTicket(ticket('IN_PROGRESS'), support)).toBe(true);
    expect(canAttachToTicket(ticket('CLOSED'), admin)).toBe(false);
    expect(canAttachToTicket(ticket('NEW'), otherRequester)).toBe(false);
  });
});

describe('rating the solution', () => {
  const now = new Date('2026-11-20T12:00:00Z');
  const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

  it('is for the requester, once, while resolved or up to 14 days after closing as solved', () => {
    expect(canRate(ticket('RESOLVED'), owner, now)).toBe(true);
    expect(canRate(ticket('RESOLVED'), support, now)).toBe(false);
    expect(canRate(ticket('RESOLVED'), otherRequester, now)).toBe(false);
    // Staff who opened a ticket for themselves still don't rate it.
    const ownTicket = { ...ticket('RESOLVED'), requesterId: support.userId };
    expect(canRate(ownTicket, support, now)).toBe(false);
    expect(canRate(ownTicket, { userId: support.userId, role: 'ADMIN' }, now)).toBe(false);
    expect(canRate({ ...ticket('RESOLVED'), ratedAt: daysAgo(1) }, owner, now)).toBe(false);

    const closed = (days: number, closeReason: 'DUPLICATE' | null = null) => ({
      ...ticket('CLOSED'),
      closedAt: daysAgo(days),
      closeReason,
    });
    expect(canRate(closed(14), owner, now)).toBe(true);
    expect(canRate(closed(14.01), owner, now)).toBe(false);
    expect(canRate(closed(1, 'DUPLICATE'), owner, now)).toBe(false);
    for (const status of ['NEW', 'IN_PROGRESS', 'WAITING_ON_REQUESTER'] as const) {
      expect(canRate(ticket(status), owner, now)).toBe(false);
    }
  });
});

describe('taking a ticket from a queue', () => {
  it('is for Support and Admin, while the ticket is open and no person is assigned', () => {
    expect(canTake(ticket('NEW'), support)).toBe(true);
    expect(canTake(ticket('WAITING_ON_REQUESTER'), admin)).toBe(true);
    expect(canTake(ticket('NEW'), owner)).toBe(false);
    expect(canTake(ticket('CLOSED'), support)).toBe(false);
    expect(canTake({ ...ticket('NEW'), assignees: [{ id: 30 }] }, support)).toBe(false);
  });
});

describe('the actions sent to the ticket page', () => {
  it('match the individual rules', () => {
    expect(ticketActions(ticket('NEW'), owner)).toEqual({
      canEditText: true,
      canEditPriorityAndCategory: false,
      canAssign: false,
      canDelete: false,
      canComment: true,
      canAddInternalNote: false,
      canAttachToTicket: true,
      canRate: false,
      canTake: false,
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
