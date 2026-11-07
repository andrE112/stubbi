import type { TicketStatus } from '@stubbi/shared';
import { STATUS_LABELS } from '../../tickets/labels.ts';
import { Badge } from '../Badge/Badge.tsx';
import type { BadgeTone } from '../Badge/Badge.tsx';

// Which Badge colour each status gets. The label always carries the meaning too, so
// the colour is never the only thing telling the statuses apart.
const STATUS_TONES: Record<TicketStatus, BadgeTone> = {
  NEW: 'info',
  IN_PROGRESS: 'neutral',
  WAITING_ON_REQUESTER: 'warning',
  RESOLVED: 'success',
  // Stronger than In progress: the ticket is finished.
  CLOSED: 'strong',
};

/** A ticket's status as a coloured label. */
export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  return <Badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Badge>;
}
