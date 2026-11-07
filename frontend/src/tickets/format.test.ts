import { describe, expect, it } from 'vitest';
import { formatAge, formatHours } from './format.ts';

describe('formatHours', () => {
  it('reads like people speak: under an hour, hours, then days from two days on', () => {
    expect(formatHours(0.4)).toBe('under 1 hour');
    expect(formatHours(1)).toBe('1 hour');
    expect(formatHours(5.46)).toBe('5.5 hours');
    expect(formatHours(47.9)).toBe('47.9 hours');
    expect(formatHours(47.96)).toBe('2 days');
    expect(formatHours(48)).toBe('2 days');
    expect(formatHours(77)).toBe('3.2 days');
  });
});

describe('formatAge', () => {
  const now = new Date('2026-11-07T12:00:00Z');

  it('counts whole days since then', () => {
    expect(formatAge('2026-11-07T08:00:00Z', now)).toBe('today');
    expect(formatAge('2026-11-06T11:00:00Z', now)).toBe('1 day');
    expect(formatAge('2026-10-26T12:00:00Z', now)).toBe('12 days');
  });
});
