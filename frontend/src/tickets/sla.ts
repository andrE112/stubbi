import type { TicketSla } from '@stubbi/shared';
import { formatDateTime } from './format.ts';

// How a ticket's SLA deadlines (F-18) are described on screen. The API says when each
// deadline is and whether it is missed right now; this turns that into a short state.

/** Where a deadline stands, as a word and the colour of its badge. */
export type DeadlineState =
  | { kind: 'overdue'; label: 'Overdue' }
  | { kind: 'met'; label: 'Met' }
  | { kind: 'missed'; label: 'Missed' }
  | { kind: 'running'; label: string }
  | { kind: 'ended'; label: 'not counted: closed without it' }
  | { kind: 'none'; label: '' };

// "in 3 hours", "in 2 days": the browser's own wording (Intl.RelativeTimeFormat).
const relativeTime = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/**
 * How long until a moment in the future, roughly: "in 45 minutes", "in 3 hours", "in 2 days",
 * and "now" once it is here (the page may have been open for a while, or this computer's
 * clock may be a little ahead of the server's).
 */
export function formatTimeUntil(isoDate: string, now = new Date()): string {
  const minutes = Math.round((Date.parse(isoDate) - now.getTime()) / 60_000);
  if (minutes <= 0) return 'now';
  if (minutes < 60) return relativeTime.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (hours < 48) return relativeTime.format(hours, 'hour');
  return relativeTime.format(Math.round(hours / 24), 'day');
}

/**
 * One deadline's state:
 *   - met / missed: the thing it waits for happened (`doneAt`), before or after it;
 *   - overdue: it hasn't happened, and the deadline has passed (the API says so);
 *   - running: it hasn't happened yet, and there is still time ("due in 3 hours");
 *   - ended: the ticket was closed without it (a duplicate never answered, a cancelled
 *     ticket never resolved): the deadline no longer counts;
 *   - none: there is no deadline.
 */
export function deadlineState(
  dueAt: string | null,
  doneAt: string | null,
  overdue: boolean,
  stillOpen: boolean,
  now = new Date(),
): DeadlineState {
  if (!dueAt) return { kind: 'none', label: '' };
  if (doneAt) {
    return Date.parse(doneAt) <= Date.parse(dueAt)
      ? { kind: 'met', label: 'Met' }
      : { kind: 'missed', label: 'Missed' };
  }
  if (overdue) return { kind: 'overdue', label: 'Overdue' };
  if (!stillOpen) return { kind: 'ended', label: 'not counted: closed without it' };
  return { kind: 'running', label: `due ${formatTimeUntil(dueAt, now)}` };
}

/**
 * How much of a deadline's time is used, from 0 to 1: the time since `from` (when the
 * ticket was created, where both deadlines start) out of the whole time until `dueAt`.
 * For the bar under a running deadline on the ticket page.
 */
export function timeUsed(from: string, dueAt: string, now = new Date()): number {
  const start = Date.parse(from);
  const total = Date.parse(dueAt) - start;
  if (total <= 0) return 1;
  return Math.min(1, Math.max(0, (now.getTime() - start) / total));
}

/** Is the ticket past any deadline right now? For the list's "Overdue" badge. */
export function isOverdue(sla: TicketSla | null): boolean {
  return sla !== null && (sla.responseOverdue || sla.resolutionOverdue);
}

/** Which deadlines a ticket has missed, in words, for a tooltip: "Past the response deadline". */
export function overdueReason(sla: TicketSla): string {
  if (sla.responseOverdue && sla.resolutionOverdue) {
    return 'Past the response and the resolution deadline';
  }
  return sla.responseOverdue ? 'Past the response deadline' : 'Past the resolution deadline';
}

/** "15/11/2026, 14:00", or a dash when there is no deadline. */
export function formatDeadline(dueAt: string | null): string {
  return dueAt ? formatDateTime(dueAt) : '–';
}
