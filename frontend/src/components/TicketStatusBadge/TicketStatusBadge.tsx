import type { TicketStatus } from '@stubbi/shared';
import { STATUS_LABELS } from '../../tickets/labels.ts';
import { Badge } from '../Badge/Badge.tsx';
import type { BadgeTone } from '../Badge/Badge.tsx';

// One colour per status (ADR-011): New blue, In progress violet, Waiting amber, Resolved
// green, Closed grey. The label always carries the meaning too, so the colour is never the
// only thing telling the statuses apart.
const STATUS_TONES: Record<TicketStatus, BadgeTone> = {
  NEW: 'info',
  IN_PROGRESS: 'progress',
  WAITING_ON_REQUESTER: 'warning',
  RESOLVED: 'success',
  CLOSED: 'neutral',
};

/** A ticket's status as a coloured label. */
export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  return <Badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Badge>;
}
