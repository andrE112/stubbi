import { describe, expect, it } from 'vitest';
import { formatStep, presetRange, readSelection } from './reportRange.ts';

const now = new Date('2026-11-14T23:30:00Z');

describe('presetRange', () => {
  it('ends today and covers exactly that many days (UTC)', () => {
    expect(presetRange('7d', now)).toEqual({ from: '2026-11-08', to: '2026-11-14' });
    expect(presetRange('30d', now)).toEqual({ from: '2026-10-16', to: '2026-11-14' });
    expect(presetRange('90d', now)).toEqual({ from: '2026-08-17', to: '2026-11-14' });
  });

  it('starts "the last 12 months" on the 1st, so the time line begins with a whole month', () => {
    // This month so far and the eleven before it.
    expect(presetRange('12m', now)).toEqual({ from: '2025-12-01', to: '2026-11-14' });
    // Across a year's start, and on the 1st itself.
    expect(presetRange('12m', new Date('2026-01-01T00:00:00Z'))).toEqual({
      from: '2025-02-01',
      to: '2026-01-01',
    });
  });
});

describe('readSelection', () => {
  const read = (query: string) => readSelection(new URLSearchParams(query), now);

  it('is the last 30 days unless the address says otherwise', () => {
    expect(read('')).toEqual({
      preset: '30d',
      range: { from: '2026-10-16', to: '2026-11-14' },
      problem: null,
    });
    expect(read('range=nonsense').preset).toBe('30d');
  });

  it('reads a preset', () => {
    expect(read('range=7d')).toMatchObject({ preset: '7d', range: { from: '2026-11-08' } });
    expect(read('range=12m')).toMatchObject({ preset: '12m', range: { from: '2025-12-01' } });
  });

  it('reads a typed range, which is no preset', () => {
    expect(read('from=2026-10-01&to=2026-10-31')).toEqual({
      preset: null,
      range: { from: '2026-10-01', to: '2026-10-31' },
      problem: null,
    });
  });

  it('says what is wrong with a typed range, and keeps what was typed', () => {
    expect(read('from=2026-10-31&to=2026-10-01')).toEqual({
      preset: null,
      range: { from: '2026-10-31', to: '2026-10-01' },
      problem: 'The last day must not be before the first day.',
    });
    expect(read('from=2020-01-01&to=2026-01-01').problem).toBe(
      'A report covers at most two years.',
    );
    expect(read('from=2026-10-01').problem).toBe('Enter the last day as YYYY-MM-DD.');
  });
});

describe('formatStep', () => {
  it('names a day, a week and a month', () => {
    expect(formatStep('2026-11-02', 'day').fullLabel).toBe(
      new Date('2026-11-02T00:00:00Z').toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      }),
    );
    expect(formatStep('2026-11-02', 'week').fullLabel).toMatch(/^Week of /);
    // A month is named with its year.
    expect(formatStep('2026-11-01', 'month').label).toMatch(/2026/);
    expect(formatStep('2026-11-01', 'month').fullLabel).toMatch(/2026/);
  });
});
