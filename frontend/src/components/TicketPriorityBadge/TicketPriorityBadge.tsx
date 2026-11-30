import type { TicketPriority } from '@stubbi/shared';
import { PRIORITY_LABELS } from '../../tickets/labels.ts';
import { Icon } from '../Icon/Icon.tsx';
import type { IconName } from '../Icon/Icon.tsx';
import styles from './TicketPriorityBadge.module.scss';

// ADR-011: a priority is a word with an arrow in front, not a pill, so it doesn't compete
// with the status badge next to it. The arrows (two up, one up, flat, down) and the colours
// (red, amber, grey) say how urgent it is; the word says it too.
const PRIORITIES: Record<TicketPriority, { icon: IconName; className: string }> = {
  URGENT: { icon: 'priorityUrgent', className: styles.urgent },
  HIGH: { icon: 'priorityHigh', className: styles.high },
  MEDIUM: { icon: 'priorityMedium', className: styles.medium },
  LOW: { icon: 'priorityLow', className: styles.low },
};

/** A ticket's priority: an arrow and the word. */
export function TicketPriorityBadge({ priority }: { priority: TicketPriority }) {
  const { icon, className } = PRIORITIES[priority];
  return (
    <span className={`${styles.priority} ${className}`}>
      <Icon name={icon} size="sm" />
      {PRIORITY_LABELS[priority]}
    </span>
  );
}
