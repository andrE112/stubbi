import { describe, expect, it } from 'vitest';
import { deadlineState, formatTimeUntil, isOverdue, overdueReason, timeUsed } from './sla.ts';

const now = new Date('2026-11-15T12:00:00Z');

describe('formatTimeUntil', () => {
  it('says how long is left, roughly', () => {
    expect(formatTimeUntil('2026-11-15T12:45:00Z', now)).toBe('in 45 minutes');
    expect(formatTimeUntil('2026-11-15T15:00:00Z', now)).toBe('in 3 hours');
    expect(formatTimeUntil('2026-11-17T12:00:00Z', now)).toBe('in 2 days');
  });

  it('says "now" once the moment is here or has passed', () => {
    expect(formatTimeUntil('2026-11-15T12:00:00Z', now)).toBe('now');
    expect(formatTimeUntil('2026-11-15T11:50:00Z', now)).toBe('now');
  });
});

describe('deadlineState', () => {
  const due = '2026-11-15T14:00:00Z';

  it('is met or missed once the thing it waits for happened', () => {
    expect(deadlineState(due, '2026-11-15T13:00:00Z', false, true, now).kind).toBe('met');
    expect(deadlineState(due, due, false, true, now).kind).toBe('met');
    expect(deadlineState(due, '2026-11-15T15:00:00Z', false, false, now).kind).toBe('missed');
  });

  it('is overdue when the API says so, and running with the time left otherwise', () => {
    expect(deadlineState(due, null, true, true, now)).toEqual({
      kind: 'overdue',
      label: 'Overdue',
    });
    expect(deadlineState(due, null, false, true, now)).toEqual({
      kind: 'running',
      label: 'due in 2 hours',
    });
  });

  it('shows nothing without a deadline, and says so when the ticket was closed without it', () => {
    expect(deadlineState(null, null, false, true, now).kind).toBe('none');
    expect(deadlineState(due, null, false, false, now)).toEqual({
      kind: 'ended',
      label: 'not counted: closed without it',
    });
  });
});

describe('isOverdue and overdueReason', () => {
  const sla = {
    responseDueAt: null,
    resolutionDueAt: null,
    firstRespondedAt: null,
    responseOverdue: false,
    resolutionOverdue: false,
  };

  it('name the deadline that was missed', () => {
    expect(isOverdue(null)).toBe(false);
    expect(isOverdue(sla)).toBe(false);
    expect(isOverdue({ ...sla, resolutionOverdue: true })).toBe(true);
    expect(overdueReason({ ...sla, responseOverdue: true })).toBe('Past the response deadline');
    expect(overdueReason({ ...sla, resolutionOverdue: true })).toBe('Past the resolution deadline');
    expect(overdueReason({ ...sla, responseOverdue: true, resolutionOverdue: true })).toBe(
      'Past the response and the resolution deadline',
    );
  });
});

describe('timeUsed', () => {
  const created = '2026-11-30T08:00:00.000Z';
  const due = '2026-11-30T16:00:00.000Z';

  it('is the share of the time since creation, from 0 to 1', () => {
    expect(timeUsed(created, due, new Date('2026-11-30T08:00:00.000Z'))).toBe(0);
    expect(timeUsed(created, due, new Date('2026-11-30T12:00:00.000Z'))).toBe(0.5);
    expect(timeUsed(created, due, new Date('2026-11-30T14:00:00.000Z'))).toBe(0.75);
  });

  it('stays between 0 and 1, also for a clock that is off or a deadline without time', () => {
    expect(timeUsed(created, due, new Date('2026-11-30T07:00:00.000Z'))).toBe(0);
    expect(timeUsed(created, due, new Date('2026-11-30T20:00:00.000Z'))).toBe(1);
    expect(timeUsed(created, created)).toBe(1);
  });
});
