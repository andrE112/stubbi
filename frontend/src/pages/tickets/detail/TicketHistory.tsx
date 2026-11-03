import type { TicketEvent } from '@stubbi/shared';
import { formatDateTime } from '../../../tickets/format.ts';
import { CLOSE_REASON_LABELS, PRIORITY_LABELS, STATUS_LABELS } from '../../../tickets/labels.ts';
import styles from './TicketHistory.module.scss';

// Turns one history entry into a sentence, e.g. "Sam Support changed the status from New
// to In progress". `event.type` decides which fields `event.details` has (TypeScript
// follows along inside each `case`).
function describeEvent(event: TicketEvent): string {
  // The system makes some changes itself (e.g. closing a resolved ticket after 7 days).
  const actor = event.actor?.fullName ?? 'The system';

  switch (event.type) {
    case 'CREATED':
      return `${actor} created the ticket`;

    case 'DETAILS_EDITED':
      return `${actor} edited the ${event.details.fields.join(' and ')}`;

    case 'PRIORITY_CHANGED':
      return `${actor} changed the priority from ${PRIORITY_LABELS[event.details.from]} to ${PRIORITY_LABELS[event.details.to]}`;

    case 'CATEGORY_CHANGED':
      return `${actor} changed the category from ${event.details.from.name} to ${event.details.to.name}`;

    case 'ASSIGNED': {
      const { from, to } = event.details;
      if (!to) return `${actor} unassigned the ticket${from ? ` from ${from.fullName}` : ''}`;
      if (!from) return `${actor} assigned the ticket to ${to.fullName}`;
      return `${actor} reassigned the ticket from ${from.fullName} to ${to.fullName}`;
    }

    case 'STATUS_CHANGED': {
      const { from, to, closeReason } = event.details;
      const sentence = `${actor} changed the status from ${STATUS_LABELS[from]} to ${STATUS_LABELS[to]}`;
      return closeReason ? `${sentence} (reason: ${CLOSE_REASON_LABELS[closeReason]})` : sentence;
    }
  }
}

/** The ticket's history: every change as a sentence with its time, oldest first. */
export function TicketHistory({ events }: { events: TicketEvent[] }) {
  return (
    <section aria-labelledby="history-heading">
      <h2 id="history-heading">History</h2>
      <ol className={styles.list}>
        {events.map((event) => (
          <li key={event.id} className={styles.item}>
            <p className={styles.sentence}>{describeEvent(event)}</p>
            <time className={styles.time} dateTime={event.createdAt}>
              {formatDateTime(event.createdAt)}
            </time>
            {event.comment && <p className={styles.comment}>{event.comment}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}
