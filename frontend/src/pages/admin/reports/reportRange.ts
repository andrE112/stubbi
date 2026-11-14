import { reportRangeQuerySchema } from '@stubbi/shared';
import type { ReportRange, ReportStep } from '@stubbi/shared';

// Which days the Reports page covers, read from its address:
//   /admin/reports                          the last 30 days
//   /admin/reports?range=90d                one of the presets below
//   /admin/reports?from=2026-10-01&to=2026-10-31   any other range
// Days are calendar days in UTC, as the API counts them.

export const PRESETS = [
  { key: '7d', label: 'Last 7 days', days: 7 },
  { key: '30d', label: 'Last 30 days', days: 30 },
  { key: '90d', label: 'Last 90 days', days: 90 },
  { key: '12m', label: 'Last 12 months', days: 365 },
] as const;

export type PresetKey = (typeof PRESETS)[number]['key'];
const DEFAULT_PRESET: PresetKey = '30d';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** The last `days` days up to and including today (UTC). */
export function presetRange(days: number, now = new Date()): ReportRange {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { from: day(today - (days - 1) * ONE_DAY_MS), to: day(today) };
}

export type RangeSelection = {
  /** The preset in use, or null for a range typed in by hand. */
  preset: PresetKey | null;
  /** What the two date fields show. */
  range: ReportRange;
  /** Why a typed range can't be used ("The last day must not be before the first day."). */
  problem: string | null;
};

/** Reads the address's query. Anything unknown falls back to the last 30 days. */
export function readSelection(params: URLSearchParams, now = new Date()): RangeSelection {
  const from = params.get('from');
  const to = params.get('to');
  if (from !== null || to !== null) {
    const range = { from: from ?? '', to: to ?? '' };
    // The same check the API makes, so the message appears without a request.
    const checked = reportRangeQuerySchema.safeParse(range);
    return {
      preset: null,
      range,
      problem: checked.success ? null : (checked.error.issues[0]?.message ?? 'Check the dates.'),
    };
  }

  const preset =
    PRESETS.find((candidate) => candidate.key === params.get('range')) ??
    PRESETS.find((candidate) => candidate.key === DEFAULT_PRESET)!;
  return { preset: preset.key, range: presetRange(preset.days, now), problem: null };
}

/** A day (YYYY-MM-DD, UTC) as people write it: "2 Nov 2026", or "2 Nov" without the year. */
export function formatDay(day: string, withYear = true): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: withYear ? 'numeric' : undefined,
    timeZone: 'UTC',
  });
}

/** What the table calls a step, and what the chart's title says: "day", "week", "month". */
export const STEP_HEADINGS: Record<ReportStep, string> = {
  day: 'Day',
  week: 'Week',
  month: 'Month',
};

/**
 * A step of the time line, short (under the chart) and in full (tooltip and table):
 * a day "2 Nov" / "2 Nov 2026", a week "2 Nov" / "Week of 2 Nov 2026", a month
 * "Nov 2026" / "November 2026".
 */
export function formatStep(start: string, step: ReportStep): { label: string; fullLabel: string } {
  if (step === 'month') {
    const month = (style: 'short' | 'long') =>
      new Date(`${start}T00:00:00Z`).toLocaleDateString(undefined, {
        month: style,
        year: 'numeric',
        timeZone: 'UTC',
      });
    return { label: month('short'), fullLabel: month('long') };
  }
  const full = formatDay(start);
  return { label: formatDay(start, false), fullLabel: step === 'week' ? `Week of ${full}` : full };
}
