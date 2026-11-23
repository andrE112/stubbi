// Table-driven tests for the ticket lifecycle (docs/vision-and-features.md §5).
// Each row says: for a ticket in this status, which changes may this person make?
import { describe, expect, it } from 'vitest';
import type { TicketStatus } from '@stubbi/shared';
import {
  allowedTransitions,
  findTransition,
  replyResumesWork,
  transitionInputProblems,
} from './ticket-status.ts';
import type { Actor } from './ticket-status.ts';

const REQUESTER_ID = 10;
const owner: Actor = { userId: REQUESTER_ID, role: 'REQUESTER' };
const otherRequester: Actor = { userId: 11, role: 'REQUESTER' };
const support: Actor = { userId: 20, role: 'SUPPORT' };
const admin: Actor = { userId: 30, role: 'ADMIN' };

function ticket(status: TicketStatus) {
  return { status, requesterId: REQUESTER_ID };
}

function targets(status: TicketStatus, actor: Actor): TicketStatus[] {
  return allowedTransitions(ticket(status), actor)
    .map((option) => option.to)
    .sort();
}

const STAFF_FROM_OPEN = {
  NEW: ['CLOSED', 'IN_PROGRESS'],
  IN_PROGRESS: ['CLOSED', 'RESOLVED', 'WAITING_ON_REQUESTER'],
  WAITING_ON_REQUESTER: ['CLOSED', 'IN_PROGRESS', 'RESOLVED'],
  RESOLVED: [],
  CLOSED: [],
} satisfies Record<TicketStatus, TicketStatus[]>;

const OWNER = {
  NEW: [],
  IN_PROGRESS: [],
  WAITING_ON_REQUESTER: [],
  RESOLVED: ['CLOSED', 'IN_PROGRESS'],
  CLOSED: [],
} satisfies Record<TicketStatus, TicketStatus[]>;

const STATUSES: TicketStatus[] = [
  'NEW',
  'IN_PROGRESS',
  'WAITING_ON_REQUESTER',
  'RESOLVED',
  'CLOSED',
];

describe('which changes each person may make', () => {
  for (const status of STATUSES) {
    it(`from ${status}`, () => {
      expect(targets(status, support)).toEqual(STAFF_FROM_OPEN[status]);
      expect(targets(status, admin)).toEqual(STAFF_FROM_OPEN[status]);
      expect(targets(status, owner)).toEqual(OWNER[status]);
      // Someone else's ticket: never anything.
      expect(targets(status, otherRequester)).toEqual([]);
    });
  }

  it('lets nobody change a closed ticket', () => {
    for (const actor of [owner, otherRequester, support, admin]) {
      expect(allowedTransitions(ticket('CLOSED'), actor)).toEqual([]);
    }
  });

  it('treats a staff member who asked for help like any requester on their own ticket', () => {
    const supportAsRequester = { status: 'RESOLVED' as const, requesterId: support.userId };
    const options = allowedTransitions(supportAsRequester, support).map((option) => option.to);
    expect(options.sort()).toEqual(['CLOSED', 'IN_PROGRESS']);
  });
});

describe('what a change needs', () => {
  it.each([
    // from, to, actor, comment required, close reason required
    ['NEW', 'IN_PROGRESS', support, false, false],
    ['IN_PROGRESS', 'WAITING_ON_REQUESTER', support, true, false],
    ['WAITING_ON_REQUESTER', 'IN_PROGRESS', support, false, false],
    ['IN_PROGRESS', 'RESOLVED', support, true, false],
    ['WAITING_ON_REQUESTER', 'RESOLVED', support, true, false],
    ['RESOLVED', 'IN_PROGRESS', owner, true, false],
    ['RESOLVED', 'CLOSED', owner, false, false],
    ['NEW', 'CLOSED', support, false, true],
    ['IN_PROGRESS', 'CLOSED', admin, false, true],
  ] as const)('%s → %s', (from, to, actor, commentRequired, closeReasonRequired) => {
    const option = allowedTransitions(ticket(from), actor).find((o) => o.to === to);
    expect(option).toEqual({ to, commentRequired, closeReasonRequired });
  });

  it('finds no rule for a change that is not allowed', () => {
    expect(findTransition(ticket('NEW'), support, 'RESOLVED')).toBeUndefined();
    expect(findTransition(ticket('RESOLVED'), support, 'CLOSED')).toBeUndefined();
    expect(findTransition(ticket('NEW'), owner, 'IN_PROGRESS')).toBeUndefined();
  });
});

describe('checking the input of a change', () => {
  const resolve = findTransition(ticket('IN_PROGRESS'), support, 'RESOLVED')!;
  const closeUnsolved = findTransition(ticket('NEW'), support, 'CLOSED')!;
  const confirm = findTransition(ticket('RESOLVED'), owner, 'CLOSED')!;

  it('asks for a comment where one is required', () => {
    expect(transitionInputProblems(resolve, {})).toEqual([
      { path: 'comment', message: 'Explain this change in a comment.' },
    ]);
    expect(transitionInputProblems(resolve, { comment: 'Replaced the toner.' })).toEqual([]);
  });

  it('asks for a close reason when closing without a solution', () => {
    expect(transitionInputProblems(closeUnsolved, {})).toEqual([
      { path: 'closeReason', message: 'Choose why the ticket is closed.' },
    ]);
    expect(transitionInputProblems(closeUnsolved, { closeReason: 'DUPLICATE' })).toEqual([]);
  });

  it('refuses a close reason everywhere else', () => {
    expect(transitionInputProblems(confirm, { closeReason: 'INVALID' })).toHaveLength(1);
  });
});

describe('a reply that resumes the work', () => {
  it("puts a waiting ticket back to In progress only with the requester's public reply", () => {
    expect(replyResumesWork(ticket('WAITING_ON_REQUESTER'), owner, false)).toBe(true);
    // An internal note, someone else, or a ticket that isn't waiting: nothing changes.
    expect(replyResumesWork(ticket('WAITING_ON_REQUESTER'), owner, true)).toBe(false);
    expect(replyResumesWork(ticket('WAITING_ON_REQUESTER'), support, false)).toBe(false);
    expect(replyResumesWork(ticket('WAITING_ON_REQUESTER'), otherRequester, false)).toBe(false);
    expect(replyResumesWork(ticket('IN_PROGRESS'), owner, false)).toBe(false);
  });

  it('counts a Support user who asked for help themselves as the requester', () => {
    const ownTicket = { status: 'WAITING_ON_REQUESTER' as const, requesterId: support.userId };
    expect(replyResumesWork(ownTicket, support, false)).toBe(true);
  });
});
