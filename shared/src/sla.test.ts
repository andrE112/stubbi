import { describe, expect, it } from 'vitest';
import { dueDates, slaState, slaTargetSchema, updateSlaTargetsRequestSchema } from './index.ts';

// The SLA rules every part of Stubbi shares (docs/vision-and-features.md §6): deadlines from
// the priority's targets, and when a ticket counts as overdue.

const created = new Date('2026-11-20T08:00:00Z');
const hours = (count: number) => new Date(created.getTime() + count * 60 * 60 * 1000);

describe('dueDates', () => {
  it('adds the targets to the creation time', () => {
    expect(dueDates(created, { responseMinutes: 60, resolutionMinutes: 8 * 60 })).toEqual({
      responseDueAt: hours(1),
      resolutionDueAt: hours(8),
    });
  });
});

describe('slaState', () => {
  const open = {
    status: 'IN_PROGRESS' as const,
    responseDueAt: hours(1),
    resolutionDueAt: hours(8),
    firstRespondedAt: null,
  };

  it('is not overdue before the deadlines', () => {
    const state = slaState(open, hours(0.5));
    expect(state).toEqual({
      responseDueAt: hours(1).toISOString(),
      resolutionDueAt: hours(8).toISOString(),
      firstRespondedAt: null,
      responseOverdue: false,
      resolutionOverdue: false,
    });
  });

  it('marks the first response overdue only while nobody has answered', () => {
    expect(slaState(open, hours(2)).responseOverdue).toBe(true);
    const answered = { ...open, firstRespondedAt: hours(0.5) };
    expect(slaState(answered, hours(2)).responseOverdue).toBe(false);
  });

  it('marks the solution overdue after its deadline', () => {
    expect(slaState(open, hours(9)).resolutionOverdue).toBe(true);
  });

  it('stops counting once the ticket is resolved or closed', () => {
    for (const status of ['RESOLVED', 'CLOSED'] as const) {
      const state = slaState({ ...open, status }, hours(9));
      expect(state.responseOverdue).toBe(false);
      expect(state.resolutionOverdue).toBe(false);
    }
  });

  it('never marks a ticket without deadlines overdue', () => {
    const noDeadlines = { ...open, responseDueAt: null, resolutionDueAt: null };
    expect(slaState(noDeadlines, hours(100))).toMatchObject({
      responseDueAt: null,
      resolutionDueAt: null,
      responseOverdue: false,
      resolutionOverdue: false,
    });
  });
});

describe('SLA targets', () => {
  const target = (priority: string, responseMinutes: number, resolutionMinutes: number) => ({
    priority,
    responseMinutes,
    resolutionMinutes,
  });

  it('refuses a solution time shorter than the response time', () => {
    const result = slaTargetSchema.safeParse(target('HIGH', 120, 60));
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['resolutionMinutes']);
  });

  it('needs every priority exactly once when they are saved', () => {
    const all = [
      target('URGENT', 60, 240),
      target('HIGH', 120, 480),
      target('MEDIUM', 240, 1440),
      target('LOW', 480, 2880),
    ];
    expect(updateSlaTargetsRequestSchema.safeParse({ targets: all }).success).toBe(true);
    expect(updateSlaTargetsRequestSchema.safeParse({ targets: all.slice(1) }).success).toBe(false);
    const twiceHigh = [...all.slice(0, 3), target('HIGH', 60, 60)];
    expect(updateSlaTargetsRequestSchema.safeParse({ targets: twiceHigh }).success).toBe(false);
  });
});
