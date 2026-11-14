import { describe, expect, it } from 'vitest';
import { formatAge, formatHours, formatTimeAgo, formatTimeAgoInSentence } from './format.ts';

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

describe('formatTimeAgo', () => {
  const now = new Date('2026-11-12T12:00:00Z');

  it('goes from "just now" over minutes, hours and days to the date', () => {
    expect(formatTimeAgo('2026-11-12T11:59:40Z', now)).toBe('just now');
    expect(formatTimeAgo('2026-11-12T11:55:00Z', now)).toBe('5 minutes ago');
    expect(formatTimeAgo('2026-11-12T10:00:00Z', now)).toBe('2 hours ago');
    expect(formatTimeAgo('2026-11-11T10:00:00Z', now)).toBe('yesterday');
    expect(formatTimeAgo('2026-11-09T12:00:00Z', now)).toBe('3 days ago');
    // Older than a week: the date itself, as the reader's browser writes dates.
    expect(formatTimeAgo('2026-10-01T12:00:00Z', now)).toBe(
      new Date('2026-10-01T12:00:00Z').toLocaleDateString(),
    );
  });
});

describe('formatTimeAgoInSentence', () => {
  const now = new Date('2026-11-12T12:00:00Z');

  it('reads well after a word like "created": "3 days ago", but "on" a date', () => {
    expect(formatTimeAgoInSentence('2026-11-09T12:00:00Z', now)).toBe('3 days ago');
    expect(formatTimeAgoInSentence('2026-10-01T12:00:00Z', now)).toBe(
      `on ${new Date('2026-10-01T12:00:00Z').toLocaleDateString()}`,
    );
  });
});
