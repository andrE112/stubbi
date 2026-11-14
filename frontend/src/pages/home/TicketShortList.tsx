import { useId } from 'react';
import { Link } from 'react-router';
import type { Page, TicketListItem } from '@stubbi/shared';
import { TicketPriorityBadge } from '../../components/TicketPriorityBadge/TicketPriorityBadge.tsx';
import { TicketStatusBadge } from '../../components/TicketStatusBadge/TicketStatusBadge.tsx';
import { formatDateTime, formatTimeAgoInSentence } from '../../tickets/format.ts';
import styles from './TicketShortList.module.scss';

type TicketShortListProps = {
  title: string;
  /** The first few tickets of a list; `total` says how many there are in all. */
  tickets: Page<TicketListItem>;
  /** The ticket list with the same filter, for "Show all". */
  allHref: string;
  /** Shown when the list is empty, e.g. "Nothing is waiting for you." */
  emptyText: string;
  /** Which moment each row mentions: when it was last updated, or when it was created. */
  time: 'updated' | 'created';
};

/**
 * A dashboard's short list of tickets (F-16): the first few of a ticket list, each a link
 * to its ticket, and a link to the whole list when there are more.
 */
export function TicketShortList({
  title,
  tickets,
  allHref,
  emptyText,
  time,
}: TicketShortListProps) {
  const headingId = useId();
  const more = tickets.total - tickets.items.length;

  return (
    <section className={styles.card} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.heading}>
        {title} <span className={styles.count}>{`(${tickets.total})`}</span>
      </h2>

      {tickets.items.length === 0 ? (
        <p className={styles.empty}>{emptyText}</p>
      ) : (
        <ul className={styles.list}>
          {tickets.items.map((ticket) => {
            const moment = time === 'updated' ? ticket.updatedAt : ticket.createdAt;
            return (
              <li key={ticket.id} className={styles.row}>
                <Link to={`/tickets/${ticket.id}`} className={styles.link}>
                  <span className={styles.number}>{`#${ticket.id}`}</span> {ticket.title}
                </Link>
                <span className={styles.meta}>
                  <TicketStatusBadge status={ticket.status} />
                  <TicketPriorityBadge priority={ticket.priority} />
                  <time dateTime={moment} title={formatDateTime(moment)}>
                    {`${time} ${formatTimeAgoInSentence(moment)}`}
                  </time>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {more > 0 && <Link to={allHref} className={styles.all}>{`Show all ${tickets.total}`}</Link>}
    </section>
  );
}
