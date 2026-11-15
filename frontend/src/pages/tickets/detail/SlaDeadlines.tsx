import type { TicketDetail, TicketSla } from '@stubbi/shared';
import { SLA_RUNNING_STATUSES } from '@stubbi/shared';
import { Badge } from '../../../components/Badge/Badge.tsx';
import type { BadgeTone } from '../../../components/Badge/Badge.tsx';
import { deadlineState, formatDeadline } from '../../../tickets/sla.ts';
import type { DeadlineState } from '../../../tickets/sla.ts';
import styles from './SlaDeadlines.module.scss';

const TONES: Record<DeadlineState['kind'], BadgeTone> = {
  overdue: 'danger',
  missed: 'warning',
  met: 'success',
  running: 'neutral',
  ended: 'neutral',
  none: 'neutral',
};

/**
 * The two SLA deadlines in the ticket's facts list (F-18): when each one is, and where it
 * stands (met, missed, overdue, or how long is left). Rendered inside the page's <dl>.
 */
export function SlaDeadlines({ ticket, sla }: { ticket: TicketDetail; sla: TicketSla }) {
  const stillOpen = SLA_RUNNING_STATUSES.includes(ticket.status);
  const response = deadlineState(
    sla.responseDueAt,
    sla.firstRespondedAt,
    sla.responseOverdue,
    stillOpen,
  );
  const resolution = deadlineState(
    sla.resolutionDueAt,
    ticket.resolvedAt,
    sla.resolutionOverdue,
    stillOpen,
  );

  return (
    <>
      <dt>Response due</dt>
      <dd className={styles.deadline}>
        {formatDeadline(sla.responseDueAt)}
        <State state={response} />
      </dd>
      <dt>Resolution due</dt>
      <dd className={styles.deadline}>
        {formatDeadline(sla.resolutionDueAt)}
        <State state={resolution} />
      </dd>
    </>
  );
}

function State({ state }: { state: DeadlineState }) {
  if (state.kind === 'none') return null;
  // A deadline still running, or one that no longer counts: a short note, not a badge.
  if (state.kind === 'running' || state.kind === 'ended') {
    return <span className={styles.left}>{`(${state.label})`}</span>;
  }
  return <Badge tone={TONES[state.kind]}>{state.label}</Badge>;
}
