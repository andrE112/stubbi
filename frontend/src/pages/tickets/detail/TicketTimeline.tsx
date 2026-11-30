import type { ReactNode } from 'react';
import type { GroupRef, Person, TicketComment, TicketEvent } from '@stubbi/shared';
import { Avatar } from '../../../components/Avatar/Avatar.tsx';
import { Badge } from '../../../components/Badge/Badge.tsx';
import { Icon } from '../../../components/Icon/Icon.tsx';
import type { IconName } from '../../../components/Icon/Icon.tsx';
import { Markdown } from '../../../components/Markdown/Markdown.tsx';
import { Stars } from '../../../components/Stars/Stars.tsx';
import { TicketStatusBadge } from '../../../components/TicketStatusBadge/TicketStatusBadge.tsx';
import { joinNodes } from '../../../components/UserName/joinNodes.tsx';
import { UserName } from '../../../components/UserName/UserName.tsx';
import { formatDateTime } from '../../../tickets/format.ts';
import { CLOSE_REASON_LABELS, PRIORITY_LABELS } from '../../../tickets/labels.ts';
import { AttachmentList } from './AttachmentList.tsx';
import { TicketText } from './TicketPictures.tsx';
import styles from './TicketTimeline.module.scss';

// Turns one history entry into a sentence, e.g. "Sam Support changed the status from New
// to In progress". `event.type` decides which fields `event.details` has (TypeScript
// follows along inside each `case`). It returns a ReactNode (anything React can show: text
// or elements): the people are UserName elements, which an admin can click (F-22), and a
// status change shows both statuses as the same coloured badges as next to the title.
// <>...</> is a "fragment": it groups text and elements without adding an element.
function describeEvent(event: TicketEvent): ReactNode {
  // The system makes some changes itself (closing a resolved ticket after 7 days):
  // then there is no actor.
  const actor = event.actor ? <UserName user={event.actor} /> : 'The system';

  switch (event.type) {
    case 'CREATED':
      return <>{actor} created the ticket</>;

    case 'DETAILS_EDITED':
      return (
        <>
          {actor} edited the {event.details.fields.join(' and ')}
        </>
      );

    case 'PRIORITY_CHANGED':
      return (
        <>
          {actor} changed the priority from {PRIORITY_LABELS[event.details.from]} to{' '}
          {PRIORITY_LABELS[event.details.to]}
        </>
      );

    case 'CATEGORY_CHANGED':
      return (
        <>
          {actor} changed the category from {event.details.from.name} to {event.details.to.name}
        </>
      );

    // From the time a ticket had one assignee only; old histories still contain it.
    case 'ASSIGNED': {
      const { from, to } = event.details;
      if (!to) {
        return (
          <>
            {actor} unassigned the ticket
            {from && (
              <>
                {' from '}
                <UserName user={from} />
              </>
            )}
          </>
        );
      }
      if (!from) {
        return (
          <>
            {actor} assigned the ticket to <UserName user={to} />
          </>
        );
      }
      return (
        <>
          {actor} reassigned the ticket from <UserName user={from} /> to <UserName user={to} />
        </>
      );
    }

    case 'ASSIGNEES_CHANGED': {
      // Groups first, then people: "Sam Support assigned the group Network team and Ada
      // Admin". The person who made the change reads as "themself" ("Sam Support assigned
      // themself and Ada Admin"), not by name a second time.
      const names = (groups: GroupRef[], people: Person[]) =>
        joinNodes(
          [
            ...groups.map((group) => `the group ${group.name}`),
            ...people.map((person) =>
              person.id === event.actor?.id ? 'themself' : <UserName user={person} />,
            ),
          ],
          ', ',
          ' and ',
        );
      const { added, removed, addedGroups, removedGroups } = event.details;
      const anyAdded = added.length > 0 || addedGroups.length > 0;
      const anyRemoved = removed.length > 0 || removedGroups.length > 0;
      const addedNames = names(addedGroups, added);
      const removedNames = names(removedGroups, removed);
      if (anyAdded && anyRemoved) {
        return (
          <>
            {actor} assigned {addedNames} and removed {removedNames}
          </>
        );
      }
      if (anyAdded) {
        return (
          <>
            {actor} assigned {addedNames}
          </>
        );
      }
      if (anyRemoved) {
        return (
          <>
            {actor} removed {removedNames}
          </>
        );
      }
      return <>{actor} changed the assignees</>;
    }

    case 'STATUS_CHANGED': {
      const { from, to, closeReason } = event.details;
      return (
        <>
          {actor} changed the status from <TicketStatusBadge status={from} /> to{' '}
          <TicketStatusBadge status={to} />
          {closeReason && ` (reason: ${CLOSE_REASON_LABELS[closeReason]})`}
        </>
      );
    }

    case 'RATED':
      return (
        <>
          {/* The stars say "4 of 5 stars" to a screen reader. */}
          {actor} rated the solution <Stars value={event.details.rating} />
        </>
      );
  }
}

// One entry of the timeline: either a change from the history or a comment. Like
// OpenDialog in TicketDetailPage.tsx, `kind` tells which of the two it is.
type TimelineEntry =
  | { kind: 'event'; createdAt: string; event: TicketEvent }
  | { kind: 'comment'; createdAt: string; comment: TicketComment };

/**
 * Puts the comments and the history entries into one list, oldest first, so the page
 * reads like the story of the ticket. Both lists arrive sorted already; they only have
 * to be interleaved by time.
 */
function mergeTimeline(events: TicketEvent[], comments: TicketComment[]): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    // Comments first: sort() keeps the order of entries with the same time, so a reply
    // shows before the status change it caused ("Waiting on requester" -> "In progress").
    ...comments.map((comment) => ({
      kind: 'comment' as const,
      createdAt: comment.createdAt,
      comment,
    })),
    ...events.map((event) => ({ kind: 'event' as const, createdAt: event.createdAt, event })),
  ];
  // Date.parse turns the ISO text into milliseconds, which can be subtracted.
  return entries.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

// A small picture for each kind of change, on the timeline's line (ADR-011).
const EVENT_ICONS: Record<TicketEvent['type'], IconName> = {
  CREATED: 'plus',
  DETAILS_EDITED: 'edit',
  PRIORITY_CHANGED: 'priorityHigh',
  CATEGORY_CHANGED: 'categories',
  ASSIGNED: 'users',
  ASSIGNEES_CHANGED: 'users',
  STATUS_CHANGED: 'arrowRight',
  RATED: 'star',
};

// A change from the history: a short grey line with a small icon on the timeline, so the
// conversation stands out.
function EventItem({ event }: { event: TicketEvent }) {
  return (
    <li className={styles.event}>
      <span className={styles.marker} aria-hidden="true">
        <Icon name={EVENT_ICONS[event.type]} size="sm" />
      </span>
      <div className={styles.eventText}>
        <div className={styles.line}>
          <p className={styles.sentence}>{describeEvent(event)}</p>
          <time className={styles.time} dateTime={event.createdAt}>
            {formatDateTime(event.createdAt)}
          </time>
        </div>
        {/* The note written together with the change, e.g. what solved the problem. */}
        {event.comment && <Markdown text={event.comment} className={styles.eventComment} />}
      </div>
    </li>
  );
}

function CommentItem({ comment, ticketId }: { comment: TicketComment; ticketId: number }) {
  // An internal note looks clearly different, so Support never mistakes it for
  // something the requester can read (only Support and Admin ever receive one).
  const className = comment.isInternal ? `${styles.comment} ${styles.internal}` : styles.comment;

  // The author's avatar on the timeline's line, the comment as a card next to it.
  return (
    <li className={styles.entry}>
      <Avatar name={comment.author.fullName} id={comment.author.id} />
      <div className={className}>
        <div className={styles.commentHeader}>
          <UserName user={comment.author} className={styles.author} />
          <time className={styles.time} dateTime={comment.createdAt}>
            {formatDateTime(comment.createdAt)}
          </time>
          {comment.isInternal && (
            <Badge tone="warning">
              <Icon name="lock" size="sm" />
              Internal note
            </Badge>
          )}
        </div>
        <TicketText text={comment.body} attachments={comment.attachments} className={styles.body} />
        {comment.attachments.length > 0 && (
          <AttachmentList
            attachments={comment.attachments}
            zipName={`ticket-${ticketId}-comment-${comment.id}-files.zip`}
            withHeading
          />
        )}
      </div>
    </li>
  );
}

type TicketTimelineProps = {
  /** The ticket's number, for the names of "Download all" ZIP files. */
  ticketId: number;
  events: TicketEvent[];
  comments: TicketComment[];
};

/** The conversation and the history of the ticket in one list, oldest first. */
export function TicketTimeline({ ticketId, events, comments }: TicketTimelineProps) {
  return (
    <section aria-labelledby="activity-heading" className={styles.section}>
      <h2 id="activity-heading" className={styles.heading}>
        Activity
      </h2>
      <ol className={styles.list}>
        {mergeTimeline(events, comments).map((entry) =>
          entry.kind === 'event' ? (
            <EventItem key={`event-${entry.event.id}`} event={entry.event} />
          ) : (
            <CommentItem
              key={`comment-${entry.comment.id}`}
              comment={entry.comment}
              ticketId={ticketId}
            />
          ),
        )}
      </ol>
    </section>
  );
}
